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
    private final SyncLogMapper syncLogMapper;
    private final ObjectMapper objectMapper;

    @Value("${app.feishu.app-id:}")
    private String defaultAppId;
    @Value("${app.feishu.app-secret:}")
    private String defaultAppSecret;

    private static final String FEISHU_HOST = "https://open.feishu.cn";
    private static final DateTimeFormatter MINUTE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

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
        return firstNonBlank(settingService.get("feishuBitableTableName", ""), "注塑报工明细");
    }

    public boolean isConfigured() {
        return !appId().isBlank() && !appSecret().isBlank() && !appToken().isBlank();
    }

    /** 兼容用户直接粘贴多维表格链接：提取 app_token 与 table_id */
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
        return token;
    }

    public List<Map<String, Object>> listTables(String appId, String appSecret, String appToken) throws Exception {
        String token = tenantToken(appId, appSecret);
        String base = appToken == null ? "" : normalizeAppToken(appToken);
        if (base.isBlank()) throw new BusinessException("请填写多维表格链接或 app_token");
        List<Map<String, Object>> result = new ArrayList<>();
        String pageToken = null;
        do {
            String url = FEISHU_HOST + "/open-apis/bitable/v1/apps/" + enc(base) + "/tables?page_size=100"
                    + (pageToken == null ? "" : "&page_token=" + enc(pageToken));
            JsonNode root = send(authGet(url, token));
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

    public Map<String, Object> testConnection(String appId, String appSecret, String appToken) throws Exception {
        String token = tenantToken(appId, appSecret);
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

    public Map<String, Object> sync(String appId, String appSecret, String appToken, String tableId, String tableName) {
        LocalDateTime started = LocalDateTime.now();
        try {
            String base = normalizeAppToken(appToken);
            if (appId == null || appId.isBlank() || appSecret == null || appSecret.isBlank()) {
                throw new BusinessException("请先配置飞书 App ID 和 App Secret");
            }
            if (base.isBlank()) throw new BusinessException("请填写飞书多维表格链接或 app_token");
            String targetTableId = tableId == null ? "" : tableId.trim();
            String targetTableName = tableName == null || tableName.isBlank() ? "注塑报工明细" : tableName.trim();
            List<Map<String, Object>> tables = null;
            if (targetTableId.isBlank()) {
                tables = listTables(appId, appSecret, base);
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

            String token = tenantToken(appId, appSecret);
            List<Map<String, Object>> items = fetchAllRecords(token, base, targetTableId);
            String finalTableId = targetTableId;
            recordMapper.delete(Wrappers.<FeishuBitableRecord>lambdaQuery()
                    .eq(FeishuBitableRecord::getAppToken, base)
                    .eq(FeishuBitableRecord::getTableId, finalTableId));
            LocalDateTime now = LocalDateTime.now();
            for (Map<String, Object> item : items) {
                FeishuBitableRecord r = new FeishuBitableRecord();
                r.setAppToken(base);
                r.setTableId(finalTableId);
                r.setRecordId(String.valueOf(item.get("recordId")));
                r.setFieldsJson(objectMapper.writeValueAsString(item.get("fields")));
                r.setSyncedAt(now);
                recordMapper.insert(r);
            }
            String summary = "读取飞书多维表格「" + targetTableName + "」完成，共 " + items.size() + " 条";
            writeLog(started, "SUCCESS", items.size(), summary);
            settingService.put("feishuBitableLastSyncAt", now.format(MINUTE_FMT), "飞书多维表格最近同步时间");
            settingService.put("feishuBitableLastSyncCount", String.valueOf(items.size()), "飞书多维表格最近同步条数");
            settingService.put("feishuBitableLastSyncMessage", summary, "飞书多维表格最近同步结果");
            settingService.put("feishuBitableLastSyncStatus", "SUCCESS", "飞书多维表格最近同步状态");
            settingService.put("feishuBitableTableId", finalTableId, "飞书多维表格数据表 ID");
            if (tableName != null && !tableName.isBlank()) settingService.put("feishuBitableTableName", tableName.trim(), "飞书多维表格数据表名称");

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("total", items.size());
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

    private List<Map<String, Object>> fetchAllRecords(String token, String appToken, String tableId) throws Exception {
        List<Map<String, Object>> items = new ArrayList<>();
        String pageToken = null;
        do {
            String url = FEISHU_HOST + "/open-apis/bitable/v1/apps/" + enc(appToken) + "/tables/" + enc(tableId)
                    + "/records?page_size=500" + (pageToken == null ? "" : "&page_token=" + enc(pageToken));
            JsonNode root = send(authGet(url, token));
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

    public Map<String, Object> records(String keyword, int limit) {
        String base = appToken();
        String tableId = tableId();
        Map<String, Object> result = new LinkedHashMap<>();
        if (base.isBlank() || tableId.isBlank()) {
            result.put("total", 0);
            result.put("columns", List.of());
            result.put("rows", List.of());
            return result;
        }
        List<FeishuBitableRecord> all = recordMapper.selectList(Wrappers.<FeishuBitableRecord>lambdaQuery()
                .eq(FeishuBitableRecord::getAppToken, base)
                .eq(FeishuBitableRecord::getTableId, tableId)
                .orderByAsc(FeishuBitableRecord::getId));
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        List<FeishuBitableRecord> filtered = new ArrayList<>();
        for (FeishuBitableRecord r : all) {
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
        result.put("lastSyncAt", settingService.get("feishuBitableLastSyncAt", ""));
        result.put("lastSyncCount", settingService.get("feishuBitableLastSyncCount", ""));
        result.put("lastSyncMessage", settingService.get("feishuBitableLastSyncMessage", ""));
        result.put("lastSyncStatus", settingService.get("feishuBitableLastSyncStatus", ""));
        return result;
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