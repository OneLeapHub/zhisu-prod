package com.zhisu.prod.feishu;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import com.zhisu.prod.system.SettingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class FeishuBitableService {
    private final SettingService settingService;
    private final FeishuBitableRecordMapper recordMapper;
    private final FeishuBitableViewMapper viewMapper;
    private final FeishuBitableViewRecordMapper viewRecordMapper;
    private final SyncLogMapper syncLogMapper;
    private final TransactionTemplate transactionTemplate;
    private final ObjectMapper objectMapper;

    @Value("${app.feishu.app-id:}")
    private String defaultAppId;
    @Value("${app.feishu.app-secret:}")
    private String defaultAppSecret;

    private static final String FEISHU_HOST = "https://open.feishu.cn";
    private static final String DEFAULT_TABLE_NAME = "注塑工作明细";
    private static final DateTimeFormatter MINUTE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final int RATE_LIMIT_CODE = 99991400;
    private static final Set<Integer> TOKEN_INVALID_CODES = Set.of(99991663, 99991668);

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private volatile String tenantTokenCache;
    private volatile long tenantTokenExpireAt;
    private volatile int tenantTokenCacheKey;

    public String appId() {
        return firstNonBlank(settingService.get("feishuAppId", ""), defaultAppId);
    }

    public String appSecret() {
        return firstNonBlank(settingService.get("feishuAppSecret", ""), defaultAppSecret);
    }

    public String appToken() {
        return normalizeAppToken(settingService.get("feishuBitableAppToken", ""));
    }

    public String tableId() {
        return settingService.get("feishuBitableTableId", "");
    }

    public String tableName() {
        return firstNonBlank(settingService.get("feishuBitableTableName", ""), DEFAULT_TABLE_NAME);
    }

    public boolean isConfigured() {
        return !appId().isBlank() && !appSecret().isBlank() && !appToken().isBlank();
    }

    /** 兼容用户直接粘贴多维表格链接：提取 app_token */
    public static String normalizeAppToken(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        int idx = s.indexOf("/base/");
        if (idx >= 0) {
            String rest = s.substring(idx + 6);
            int end = rest.length();
            for (char c : new char[]{'?', '#', '/', ' '}) {
                int p = rest.indexOf(c);
                if (p >= 0 && p < end) end = p;
            }
            return rest.substring(0, end).trim();
        }
        return s;
    }

    /** 兼容用户直接粘贴多维表格链接：提取 table_id */
    public static String parseTableIdFromUrl(String raw) {
        if (raw == null) return "";
        int idx = raw.indexOf("table=");
        if (idx < 0) return "";
        String rest = raw.substring(idx + 6);
        int end = rest.length();
        for (char c : new char[]{'&', '#', ' '}) {
            int p = rest.indexOf(c);
            if (p >= 0 && p < end) end = p;
        }
        return rest.substring(0, end).trim();
    }

    public String tenantToken(String appId, String appSecret) throws Exception {
        if (appId == null || appId.isBlank() || appSecret == null || appSecret.isBlank()) {
            throw new BusinessException("请先填写飞书 App ID 和 App Secret");
        }
        int cacheKey = Objects.hash(appId.trim(), appSecret.trim());
        String cached = tenantTokenCache;
        if (cached != null && cacheKey == tenantTokenCacheKey && System.currentTimeMillis() < tenantTokenExpireAt) {
            return cached;
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("app_id", appId.trim());
        payload.put("app_secret", appSecret.trim());
        HttpRequest req = HttpRequest.newBuilder(URI.create(FEISHU_HOST + "/open-apis/auth/v3/tenant_access_token/internal"))
                .timeout(Duration.ofSeconds(20))
                .header("Content-Type", "application/json; charset=utf-8")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload), StandardCharsets.UTF_8))
                .build();
        JsonNode root = send(req);
        String token = root.path("tenant_access_token").asText("");
        if (token.isBlank()) throw new BusinessException("飞书未返回 tenant_access_token，请检查应用凭证");
        int expireSeconds = root.path("expire").asInt(7200);
        tenantTokenCache = token;
        tenantTokenCacheKey = cacheKey;
        tenantTokenExpireAt = System.currentTimeMillis() + Math.max(300, expireSeconds - 300) * 1000L;
        return token;
    }

    private void invalidateTenantToken() {
        tenantTokenCache = null;
        tenantTokenExpireAt = 0L;
    }

    public List<Map<String, Object>> listTables(String appId, String appSecret, String appToken) throws Exception {
        String base = appToken == null ? "" : normalizeAppToken(appToken);
        if (base.isBlank()) throw new BusinessException("请填写多维表格链接或 app_token");
        List<Map<String, Object>> result = new ArrayList<>();
        String pageToken = null;
        do {
            String url = FEISHU_HOST + "/open-apis/bitable/v1/apps/" + enc(base) + "/tables?page_size=100"
                    + (pageToken == null ? "" : "&page_token=" + enc(pageToken));
            JsonNode root = getJson(appId, appSecret, url);
            JsonNode data = root.path("data");
            for (JsonNode item : data.path("items")) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("tableId", item.path("table_id").asText(""));
                row.put("name", item.path("name").asText(""));
                row.put("revision", item.path("revision").asLong(0));
                result.add(row);
            }
            pageToken = data.path("has_more").asBoolean(false) ? data.path("page_token").asText("") : null;
            if (pageToken != null && pageToken.isBlank()) pageToken = null;
        } while (pageToken != null);
        return result;
    }

    public List<Map<String, Object>> listViews(String appId, String appSecret, String appToken, String tableId) throws Exception {
        String base = normalizeAppToken(appToken);
        if (base.isBlank()) throw new BusinessException("请填写飞书多维表格链接或 app_token");
        if (tableId == null || tableId.isBlank()) throw new BusinessException("请先选择或填写数据表");
        List<Map<String, Object>> result = new ArrayList<>();
        String pageToken = null;
        do {
            String url = FEISHU_HOST + "/open-apis/bitable/v1/apps/" + enc(base) + "/tables/" + enc(tableId)
                    + "/views?page_size=100" + (pageToken == null ? "" : "&page_token=" + enc(pageToken));
            JsonNode root = getJson(appId, appSecret, url);
            JsonNode data = root.path("data");
            for (JsonNode item : data.path("items")) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("viewId", item.path("view_id").asText(""));
                row.put("viewName", firstNonBlank(item.path("view_name").asText(""), item.path("view_id").asText("")));
                row.put("viewType", item.path("view_type").asText(""));
                result.add(row);
            }
            pageToken = data.path("has_more").asBoolean(false) ? data.path("page_token").asText("") : null;
            if (pageToken != null && pageToken.isBlank()) pageToken = null;
        } while (pageToken != null);
        return result;
    }

    public Map<String, Object> testConnection(String appId, String appSecret, String appToken) throws Exception {
        tenantToken(appId, appSecret);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ok", true);
        result.put("tokenAcquired", true);
        String base = appToken == null ? "" : normalizeAppToken(appToken);
        if (!base.isBlank()) {
            List<Map<String, Object>> tables = listTables(appId, appSecret, appToken);
            result.put("tables", tables);
            result.put("tableCount", tables.size());
        }
        return result;
    }

    private record ViewFetch(String viewId, String viewName, String viewType, List<String> recordIds) {}

    public Map<String, Object> sync(String appId, String appSecret, String appToken, String tableId, String tableName) {
        LocalDateTime started = LocalDateTime.now();
        try {
            String base = normalizeAppToken(appToken);
            if (appId == null || appId.isBlank() || appSecret == null || appSecret.isBlank()) {
                throw new BusinessException("请先配置飞书 App ID 和 App Secret");
            }
            if (base.isBlank()) throw new BusinessException("请填写飞书多维表格链接或 app_token");
            String targetTableId = tableId == null ? "" : tableId.trim();
            String targetTableName = tableName == null || tableName.isBlank() ? DEFAULT_TABLE_NAME : tableName.trim();
            if (targetTableId.isBlank()) {
                List<Map<String, Object>> tables = listTables(appId, appSecret, base);
                Map<String, Object> matched = null;
                for (Map<String, Object> t : tables) {
                    if (targetTableName.equals(String.valueOf(t.get("name")))) {
                        matched = t;
                        break;
                    }
                }
                if (matched == null) {
                    for (Map<String, Object> t : tables) {
                        if (String.valueOf(t.get("name")).contains(targetTableName)) {
                            matched = t;
                            break;
                        }
                    }
                }
                if (matched == null) {
                    throw new BusinessException("未找到名为「" + targetTableName + "」的数据表，请在飞书集成中选择正确的数据表");
                }
                targetTableId = String.valueOf(matched.get("tableId"));
            }

            List<Map<String, Object>> remoteViews = listViews(appId, appSecret, base, targetTableId);
            if (remoteViews.isEmpty()) {
                throw new BusinessException("该数据表下没有可读取的视图");
            }
            Map<String, Map<String, Object>> recordsById = new LinkedHashMap<>();
            List<ViewFetch> viewFetches = new ArrayList<>();
            List<Map<String, Object>> viewSummaries = new ArrayList<>();
            for (Map<String, Object> v : remoteViews) {
                String viewId = String.valueOf(v.get("viewId"));
                String viewName = String.valueOf(v.get("viewName"));
                String viewType = String.valueOf(v.get("viewType"));
                List<Map<String, Object>> items = fetchViewRecords(appId, appSecret, base, targetTableId, viewId);
                List<String> recordIds = new ArrayList<>();
                for (Map<String, Object> item : items) {
                    String recordId = String.valueOf(item.get("recordId"));
                    recordIds.add(recordId);
                    recordsById.putIfAbsent(recordId, castFields(item.get("fields")));
                }
                viewFetches.add(new ViewFetch(viewId, viewName, viewType, recordIds));
                Map<String, Object> summary = new LinkedHashMap<>();
                summary.put("viewId", viewId);
                summary.put("viewName", viewName);
                summary.put("viewType", viewType);
                summary.put("recordCount", recordIds.size());
                viewSummaries.add(summary);
            }

            String finalTableId = targetTableId;
            LocalDateTime now = LocalDateTime.now();
            transactionTemplate.executeWithoutResult(status -> {
                recordMapper.delete(Wrappers.<FeishuBitableRecord>lambdaQuery()
                        .eq(FeishuBitableRecord::getAppToken, base)
                        .eq(FeishuBitableRecord::getTableId, finalTableId));
                viewRecordMapper.delete(Wrappers.<FeishuBitableViewRecord>lambdaQuery()
                        .eq(FeishuBitableViewRecord::getAppToken, base)
                        .eq(FeishuBitableViewRecord::getTableId, finalTableId));
                viewMapper.delete(Wrappers.<FeishuBitableView>lambdaQuery()
                        .eq(FeishuBitableView::getAppToken, base)
                        .eq(FeishuBitableView::getTableId, finalTableId));

                for (Map.Entry<String, Map<String, Object>> e : recordsById.entrySet()) {
                    FeishuBitableRecord r = new FeishuBitableRecord();
                    r.setAppToken(base);
                    r.setTableId(finalTableId);
                    r.setRecordId(e.getKey());
                    try {
                        r.setFieldsJson(objectMapper.writeValueAsString(e.getValue()));
                    } catch (Exception ex) {
                        r.setFieldsJson("{}");
                    }
                    r.setSyncedAt(now);
                    recordMapper.insert(r);
                }
                for (ViewFetch vf : viewFetches) {
                    FeishuBitableView view = new FeishuBitableView();
                    view.setAppToken(base);
                    view.setTableId(finalTableId);
                    view.setViewId(vf.viewId());
                    view.setViewName(vf.viewName());
                    view.setViewType(vf.viewType());
                    view.setRecordCount((long) vf.recordIds().size());
                    view.setSyncedAt(now);
                    viewMapper.insert(view);
                    int sort = 0;
                    for (String recordId : vf.recordIds()) {
                        FeishuBitableViewRecord vr = new FeishuBitableViewRecord();
                        vr.setAppToken(base);
                        vr.setTableId(finalTableId);
                        vr.setViewId(vf.viewId());
                        vr.setRecordId(recordId);
                        vr.setSortOrder(sort++);
                        vr.setSyncedAt(now);
                        viewRecordMapper.insert(vr);
                    }
                }
            });

            String summary = "读取飞书多维表格「" + targetTableName + "」完成，共 " + viewFetches.size()
                    + " 个视图、" + recordsById.size() + " 条去重记录";
            writeLog(started, "SUCCESS", recordsById.size(), summary);
            settingService.put("feishuBitableLastSyncAt", now.format(MINUTE_FMT), "飞书多维表格最近同步时间");
            settingService.put("feishuBitableLastSyncCount", String.valueOf(recordsById.size()), "飞书多维表格最近同步条数");
            settingService.put("feishuBitableLastSyncMessage", summary, "飞书多维表格最近同步结果");
            settingService.put("feishuBitableLastSyncStatus", "SUCCESS", "飞书多维表格最近同步状态");
            settingService.put("feishuBitableTableId", finalTableId, "飞书多维表格数据表 ID");
            if (tableName != null && !tableName.isBlank()) settingService.put("feishuBitableTableName", tableName.trim(), "飞书多维表格数据表名称");

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("total", recordsById.size());
            result.put("recordCount", recordsById.size());
            result.put("viewCount", viewFetches.size());
            result.put("views", viewSummaries);
            result.put("tableId", finalTableId);
            result.put("tableName", targetTableName);
            result.put("syncedAt", now.format(MINUTE_FMT));
            result.put("message", summary);
            return result;
        } catch (Exception e) {
            String message = e instanceof BusinessException ? e.getMessage() : (e.getMessage() == null ? "网络异常" : e.getMessage());
            writeLog(started, "FAILED", 0, message);
            settingService.put("feishuBitableLastSyncAt", LocalDateTime.now().format(MINUTE_FMT), "飞书多维表格最近同步时间");
            settingService.put("feishuBitableLastSyncCount", "0", "飞书多维表格最近同步条数");
            settingService.put("feishuBitableLastSyncMessage", message, "飞书多维表格最近同步结果");
            settingService.put("feishuBitableLastSyncStatus", "FAILED", "飞书多维表格最近同步状态");
            if (e instanceof BusinessException be) throw be;
            throw new BusinessException("读取飞书多维表格失败：" + message);
        }
    }

    @Scheduled(cron = "${app.sync.feishu-bitable-cron:0 */30 * * * *}")
    @SchedulerLock(name = "sync_feishu_bitable", lockAtMostFor = "PT10M")
    public void scheduledSync() {
        if (!isConfigured()) return;
        try {
            sync(appId(), appSecret(), appToken(), tableId(), tableName());
        } catch (Exception e) {
            log.warn("定时读取飞书多维表格失败: {}", e.getMessage());
        }
    }

    private List<Map<String, Object>> fetchViewRecords(String appId, String appSecret, String appToken,
                                                       String tableId, String viewId) throws Exception {
        List<Map<String, Object>> items = new ArrayList<>();
        String pageToken = null;
        do {
            String url = FEISHU_HOST + "/open-apis/bitable/v1/apps/" + enc(appToken) + "/tables/" + enc(tableId)
                    + "/records?page_size=500&view_id=" + enc(viewId)
                    + (pageToken == null ? "" : "&page_token=" + enc(pageToken));
            JsonNode root = getJson(appId, appSecret, url);
            JsonNode data = root.path("data");
            for (JsonNode item : data.path("items")) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("recordId", item.path("record_id").asText(""));
                row.put("fields", objectMapper.convertValue(item.path("fields"), LinkedHashMap.class));
                items.add(row);
            }
            pageToken = data.path("has_more").asBoolean(false) ? data.path("page_token").asText("") : null;
            if (pageToken != null && pageToken.isBlank()) pageToken = null;
        } while (pageToken != null);
        return items;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> castFields(Object fields) {
        return fields instanceof Map ? (Map<String, Object>) fields : new LinkedHashMap<>();
    }

    public List<Map<String, Object>> views() {
        String base = appToken();
        String tableId = tableId();
        if (base.isBlank() || tableId.isBlank()) return List.of();
        List<FeishuBitableView> rows = viewMapper.selectList(Wrappers.<FeishuBitableView>lambdaQuery()
                .eq(FeishuBitableView::getAppToken, base)
                .eq(FeishuBitableView::getTableId, tableId)
                .orderByAsc(FeishuBitableView::getId));
        List<Map<String, Object>> result = new ArrayList<>();
        for (FeishuBitableView v : rows) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("viewId", v.getViewId());
            row.put("viewName", v.getViewName());
            row.put("viewType", v.getViewType());
            row.put("recordCount", v.getRecordCount() == null ? 0 : v.getRecordCount());
            row.put("syncedAt", v.getSyncedAt() == null ? "" : v.getSyncedAt().format(MINUTE_FMT));
            result.add(row);
        }
        return result;
    }

    public Map<String, Object> records(String keyword, int limit, String viewId) {
        String base = appToken();
        String tableId = tableId();
        Map<String, Object> result = new LinkedHashMap<>();
        if (base.isBlank() || tableId.isBlank()) {
            result.put("total", 0);
            result.put("columns", List.of());
            result.put("rows", List.of());
            return result;
        }
        Set<String> viewRecordIds = null;
        if (viewId != null && !viewId.isBlank()) {
            List<FeishuBitableViewRecord> links = viewRecordMapper.selectList(Wrappers.<FeishuBitableViewRecord>lambdaQuery()
                    .eq(FeishuBitableViewRecord::getAppToken, base)
                    .eq(FeishuBitableViewRecord::getTableId, tableId)
                    .eq(FeishuBitableViewRecord::getViewId, viewId.trim())
                    .orderByAsc(FeishuBitableViewRecord::getSortOrder));
            viewRecordIds = new LinkedHashSet<>();
            for (FeishuBitableViewRecord link : links) viewRecordIds.add(link.getRecordId());
        }
        List<FeishuBitableRecord> all = recordMapper.selectList(Wrappers.<FeishuBitableRecord>lambdaQuery()
                .eq(FeishuBitableRecord::getAppToken, base)
                .eq(FeishuBitableRecord::getTableId, tableId)
                .orderByAsc(FeishuBitableRecord::getId));
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        List<FeishuBitableRecord> filtered = new ArrayList<>();
        for (FeishuBitableRecord r : all) {
            if (viewRecordIds != null && !viewRecordIds.contains(r.getRecordId())) continue;
            if (kw.isEmpty() || r.getFieldsJson().toLowerCase().contains(kw)) filtered.add(r);
        }
        int max = Math.max(1, Math.min(limit <= 0 ? 200 : limit, 500));
        Set<String> columns = new LinkedHashSet<>();
        List<Map<String, Object>> rows = new ArrayList<>();
        int count = 0;
        for (FeishuBitableRecord r : filtered) {
            try {
                @SuppressWarnings("unchecked")
                Map<String, Object> fields = objectMapper.readValue(r.getFieldsJson(), LinkedHashMap.class);
                columns.addAll(fields.keySet());
                if (count < max) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("recordId", r.getRecordId());
                    row.put("fields", fields);
                    rows.add(row);
                }
                count++;
            } catch (Exception ignored) {
            }
        }
        result.put("total", count);
        result.put("columns", new ArrayList<>(columns));
        result.put("rows", rows);
        result.put("appToken", base);
        result.put("tableId", tableId);
        if (viewId != null && !viewId.isBlank()) result.put("viewId", viewId.trim());
        return result;
    }

    public Map<String, Object> configView() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("appId", appId());
        result.put("appSecretConfigured", !appSecret().isBlank());
        result.put("appToken", appToken());
        result.put("tableId", tableId());
        result.put("tableName", tableName());
        result.put("configured", isConfigured());
        result.put("recordCount", recordMapper.selectCount(null));
        result.put("views", views());
        result.put("lastSyncAt", settingService.get("feishuBitableLastSyncAt", ""));
        result.put("lastSyncCount", settingService.get("feishuBitableLastSyncCount", ""));
        result.put("lastSyncMessage", settingService.get("feishuBitableLastSyncMessage", ""));
        result.put("lastSyncStatus", settingService.get("feishuBitableLastSyncStatus", ""));
        return result;
    }

    private JsonNode getJson(String appId, String appSecret, String url) throws Exception {
        int rateAttempts = 0;
        int serverAttempts = 0;
        int tokenRetries = 0;
        while (true) {
            String token = tenantToken(appId, appSecret);
            HttpRequest req = authGet(url, token);
            HttpResponse<String> resp;
            try {
                resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            } catch (java.net.http.HttpTimeoutException e) {
                throw new BusinessException("连接飞书超时，请检查服务器网络是否可以访问 open.feishu.cn");
            } catch (Exception e) {
                throw new BusinessException("连接飞书失败：" + (e.getMessage() == null ? "网络异常" : e.getMessage()));
            }
            String body = resp.body() == null ? "" : resp.body();
            JsonNode node;
            try {
                node = objectMapper.readTree(body);
            } catch (Exception e) {
                throw new BusinessException("飞书接口返回内容无法解析（HTTP " + resp.statusCode() + "）");
            }
            int status = resp.statusCode();
            int code = node.path("code").asInt(0);
            if (status == 429 || code == RATE_LIMIT_CODE) {
                if (++rateAttempts > 3) throw new BusinessException("飞书接口请求过于频繁，请稍后重试");
                sleepForRetry(resp, rateAttempts);
                continue;
            }
            if ((status == 401 || TOKEN_INVALID_CODES.contains(code)) && tokenRetries++ == 0) {
                invalidateTenantToken();
                continue;
            }
            if (status >= 500 && serverAttempts++ < 2) {
                Thread.sleep(500L * serverAttempts);
                continue;
            }
            if (status >= 400) {
                String msg = node.path("msg").asText(body);
                if (status == 403) throw new BusinessException(403, "飞书应用未被添加到该多维表格或缺少 bitable 读取权限");
                if (status == 404) throw new BusinessException(404, "飞书多维表格或数据表/视图不存在");
                throw new BusinessException("飞书接口请求失败（HTTP " + status + "）：" + msg);
            }
            if (code != 0) {
                String msg = node.path("msg").asText("未知错误");
                throw new BusinessException("飞书接口错误：" + msg + "（code " + code + "）");
            }
            return node;
        }
    }

    private void sleepForRetry(HttpResponse<String> resp, int attempt) throws InterruptedException {
        long waitMs = Math.min(1000L * attempt, 5000L);
        String reset = resp.headers().firstValue("x-ogw-ratelimit-reset").orElse("").trim();
        if (!reset.isEmpty()) {
            try {
                long value = Long.parseLong(reset);
                waitMs = value > 1_000_000_000L
                        ? Math.max(200L, value * 1000L - System.currentTimeMillis())
                        : Math.max(200L, value * 1000L);
            } catch (Exception ignored) {
            }
        }
        Thread.sleep(Math.min(waitMs, 30_000L));
    }

    private HttpRequest authGet(String url, String token) {
        return HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("Authorization", "Bearer " + token)
                .GET()
                .build();
    }

    private JsonNode send(HttpRequest req) throws Exception {
        HttpResponse<String> resp;
        try {
            resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (java.net.http.HttpTimeoutException e) {
            throw new BusinessException("连接飞书超时，请检查服务器网络是否可以访问 open.feishu.cn");
        } catch (Exception e) {
            throw new BusinessException("连接飞书失败：" + (e.getMessage() == null ? "网络异常" : e.getMessage()));
        }
        String body = resp.body() == null ? "" : resp.body();
        JsonNode node;
        try {
            node = objectMapper.readTree(body);
        } catch (Exception e) {
            throw new BusinessException("飞书接口返回内容无法解析（HTTP " + resp.statusCode() + "）");
        }
        if (resp.statusCode() >= 400) {
            throw new BusinessException("飞书接口请求失败（HTTP " + resp.statusCode() + "）：" + node.path("msg").asText(body));
        }
        int code = node.path("code").asInt(0);
        if (code != 0) {
            String msg = node.path("msg").asText("未知错误");
            throw new BusinessException("飞书接口错误：" + msg + "（code " + code + "）");
        }
        return node;
    }

    private void writeLog(LocalDateTime started, String status, int count, String message) {
        try {
            SyncLog row = new SyncLog();
            row.setSource("FEISHU_BITABLE");
            row.setDirection("pull");
            row.setStatus(status);
            row.setTotalCount(count);
            row.setSuccessCount("SUCCESS".equals(status) ? count : 0);
            row.setMessage(message);
            row.setStartedAt(started);
            row.setFinishedAt(LocalDateTime.now());
            syncLogMapper.insert(row);
        } catch (Exception ignored) {
        }
    }

    private String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private String firstNonBlank(String a, String b) {
        return a != null && !a.isBlank() ? a : (b == null ? "" : b);
    }
}