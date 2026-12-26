package com.zhisu.prod.kingdee;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.system.SettingService;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Slf4j
@Service
@RequiredArgsConstructor
public class KingdeeIntegrationService {
    private static final String DEF_BASE_URL = "http://8.136.125.31:3100";
    private static final String DEF_TOKEN_URL = "/api/v1/integrations/token";
    private static final String DEF_WORK_ORDERS_PATH = "/api/v1/integrations/kingdee/work-orders";
    private static final String DEF_AUTH_HEADER = "x-service-token";
    private static final String DEF_AUTH_PREFIX = "";
    private static final DateTimeFormatter MINUTE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final String DEF_DATE_FROM = "2026-08-01";
    private static final String DEF_DATE_TO = "2027-02-28";

    private final SettingService settingService;
    private final WorkOrderMapper workOrderMapper;
    private final SyncLogMapper syncLogMapper;
    private final ObjectMapper objectMapper;

    private final HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    public Map<String, Object> getConfig() {
        Map<String, Object> cfg = new LinkedHashMap<>();
        String baseUrl = settingService.get("kingdeeBaseUrl", DEF_BASE_URL);
        String tokenUrl = settingService.get("kingdeeTokenUrl", DEF_TOKEN_URL);
        String clientId = settingService.get("kingdeeClientId", "");
        String clientSecret = settingService.get("kingdeeClientSecret", "");
        String token = settingService.get("kingdeeToken", "");
        String authHeader = settingService.get("kingdeeAuthHeader", DEF_AUTH_HEADER);
        String authPrefix = settingService.get("kingdeeAuthPrefix", DEF_AUTH_PREFIX);
        String workOrdersPath = settingService.get("kingdeeWorkOrdersPath", DEF_WORK_ORDERS_PATH);
        cfg.put("baseUrl", baseUrl);
        cfg.put("tokenUrl", tokenUrl);
        cfg.put("clientId", clientId);
        cfg.put("clientSecretConfigured", clientSecret != null && !clientSecret.isBlank());
        cfg.put("tokenConfigured", token != null && !token.isBlank());
        cfg.put("authHeader", authHeader);
        cfg.put("authPrefix", authPrefix);
        cfg.put("workOrdersPath", workOrdersPath);
        cfg.put("dateFrom", settingService.get("kingdeeDateFrom", DEF_DATE_FROM));
        cfg.put("dateTo", settingService.get("kingdeeDateTo", DEF_DATE_TO));
        cfg.put("configured", (token != null && !token.isBlank()) || (clientId != null && !clientId.isBlank() && clientSecret != null && !clientSecret.isBlank()));
        cfg.put("lastSyncAt", settingService.get("kingdeeLastSyncAt", ""));
        cfg.put("lastSyncMessage", settingService.get("kingdeeLastSyncMessage", ""));
        cfg.put("lastSyncStatus", settingService.get("kingdeeLastSyncStatus", ""));
        return cfg;
    }

    @Transactional
    public Map<String, Object> saveConfig(Map<String, Object> body) {
        String baseUrl = trimToDefault(body.get("baseUrl"), DEF_BASE_URL);
        String tokenUrl = trimToDefault(body.get("tokenUrl"), DEF_TOKEN_URL);
        String workOrdersPath = trimToDefault(body.get("workOrdersPath"), DEF_WORK_ORDERS_PATH);
        String authHeader = trimToDefault(body.get("authHeader"), DEF_AUTH_HEADER);
        String authPrefix = body.get("authPrefix") == null ? "" : String.valueOf(body.get("authPrefix"));
        String clientId = trim(body.get("clientId"));
        String clientSecret = trim(body.get("clientSecret"));
        String token = trim(body.get("token"));
        String dateFrom = trimToDefault(body.get("dateFrom"), settingService.get("kingdeeDateFrom", DEF_DATE_FROM));
        String dateTo = trimToDefault(body.get("dateTo"), settingService.get("kingdeeDateTo", DEF_DATE_TO));
        try {
            if (LocalDate.parse(dateFrom.substring(0, 10)).isAfter(LocalDate.parse(dateTo.substring(0, 10)))) {
                throw new BusinessException("同步开始日期不能晚于结束日期");
            }
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException("同步日期格式应为 yyyy-MM-dd");
        }
        if (baseUrl.endsWith("/")) baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
        if (workOrdersPath != null && !workOrdersPath.startsWith("/")) workOrdersPath = "/" + workOrdersPath;
        settingService.put("kingdeeBaseUrl", baseUrl, "金蝶集成平台地址");
        settingService.put("kingdeeTokenUrl", tokenUrl, "金蝶集成令牌接口地址");
        settingService.put("kingdeeClientId", clientId, "金蝶集成 client_id");
        if (!clientSecret.isBlank()) settingService.put("kingdeeClientSecret", clientSecret, "金蝶集成 client_secret");
        if (!token.isBlank()) settingService.put("kingdeeToken", token, "金蝶集成静态访问令牌");
        settingService.put("kingdeeAuthHeader", authHeader, "金蝶集成鉴权请求头名称");
        settingService.put("kingdeeAuthPrefix", authPrefix, "金蝶集成鉴权头前缀");
        settingService.put("kingdeeWorkOrdersPath", workOrdersPath, "金蝶生产工单接口路径");
        settingService.put("kingdeeDateFrom", dateFrom, "金蝶工单同步开始日期");
        settingService.put("kingdeeDateTo", dateTo, "金蝶工单同步结束日期");
        return getConfig();
    }

    public Map<String, Object> testConnection() {
        String token = acquireToken();
        String endpoint = buildUrl(baseUrl(), workOrdersPath(), null);
        JsonNode root = getJson(endpoint, token);
        List<JsonNode> items = extractItems(root);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ok", true);
        result.put("endpoint", endpoint);
        result.put("previewCount", items.size());
        if (!items.isEmpty()) result.put("sampleKeys", fieldNames(items.get(0)));
        result.put("rootKeys", fieldNames(root));
        if (root.has("data") && root.get("data").isObject()) {
            JsonNode dataNode = root.get("data");
            result.put("dataKeys", fieldNames(dataNode));
            Map<String, Object> pageInfo = new LinkedHashMap<>();
            for (String k : new String[]{"total", "count", "page", "pageSize", "limit", "hasMore", "cursor", "nextCursor", "next_cursor", "nextStartRow", "nextRow", "nextOffset", "offset", "startRow", "totalPages"}) {
                JsonNode v = dataNode.get(k);
                if (v == null) v = root.get(k);
                if (v != null && !v.isNull()) pageInfo.put(k, v.asText());
            }
            result.put("pageInfo", pageInfo);
        }
        result.put("message", "连接成功，已读取到 " + items.size() + " 条工单数据");
        return result;
    }

    @Transactional
    public Map<String, Object> syncWorkOrders() {
        LocalDateTime started = LocalDateTime.now();
        String message;
        String status = "SUCCESS";
        int total = 0;
        int inserted = 0;
        int updated = 0;
        int skipped = 0;
        try {
            String token = acquireToken();
            List<JsonNode> items = fetchAllWorkOrders(token);
            // 物料编码 -> 物料名称，个别明细行物料名称为空时按物料编码补全
            Map<String, String> materialNames = new HashMap<>();
            for (JsonNode item : items) {
                String code = clean(text(item, "FMaterialId.FNumber", "FMaterialNumber", "FNumber", "物料编码"));
                String nm = clean(text(item, "FMaterialId.FName", "MaterialName", "FName", "物料名称"));
                if (code != null && nm != null) materialNames.putIfAbsent(code, nm);
            }
            total = items.size();
            for (JsonNode item : items) {
                try {
                    String action = upsertItem(item, materialNames);
                    if ("inserted".equals(action)) inserted++;
                    else if ("updated".equals(action)) updated++;
                    else skipped++;
                } catch (Exception ex) {
                    skipped++;
                    String em = String.valueOf(ex.getMessage()).replace("\r", " ").replace("\n", " | ");
                    if (em.length() > 800) em = em.substring(0, 800);
                    log.warn("Kingdee work order row skipped: billNo=[{}] ext=[{}] err={}",
                            text(item, "FBillNo", "BillNo", "orderNo", "工单号"), rowKey(item), em);
                }
            }
            LocalDate rangeFrom = LocalDate.parse(settingService.get("kingdeeDateFrom", DEF_DATE_FROM).substring(0, 10));
            LocalDate rangeTo = LocalDate.parse(settingService.get("kingdeeDateTo", DEF_DATE_TO).substring(0, 10));
            int removed = workOrderMapper.delete(Wrappers.<WorkOrder>lambdaQuery()
                    .eq(WorkOrder::getSource, "KINGDEE")
                    .isNotNull(WorkOrder::getOrderDate)
                    .and(w -> w.lt(WorkOrder::getOrderDate, rangeFrom).or().gt(WorkOrder::getOrderDate, rangeTo)));
            int removedNonInjection = workOrderMapper.hardDeleteNonInjection();
            message = "金蝶工单同步完成：共 " + total + " 条，新增 " + inserted + " 条，更新 " + updated + " 条"
                    + (removed > 0 ? "，清理日期范围外旧工单 " + removed + " 条" : "")
                    + (removedNonInjection > 0 ? "，物理删除非注塑工单 " + removedNonInjection + " 条" : "")
                    + (skipped > 0 ? "，跳过 " + skipped + " 条" : "");
            settingService.put("kingdeeLastSyncAt", LocalDateTime.now().format(MINUTE_FMT), "金蝶工单最近同步时间");
            settingService.put("kingdeeLastSyncMessage", message, "金蝶工单最近同步结果");
            settingService.put("kingdeeLastSyncStatus", status, "金蝶工单最近同步状态");
        } catch (BusinessException e) {
            status = "FAILED";
            message = e.getMessage();
            settingService.put("kingdeeLastSyncAt", LocalDateTime.now().format(MINUTE_FMT), "金蝶工单最近同步时间");
            settingService.put("kingdeeLastSyncMessage", message, "金蝶工单最近同步结果");
            settingService.put("kingdeeLastSyncStatus", status, "金蝶工单最近同步状态");
            writeSyncLog(started, status, 0, 0, message);
            throw e;
        } catch (Exception e) {
            status = "FAILED";
            message = "金蝶工单同步失败：" + e.getMessage();
            settingService.put("kingdeeLastSyncAt", LocalDateTime.now().format(MINUTE_FMT), "金蝶工单最近同步时间");
            settingService.put("kingdeeLastSyncMessage", message, "金蝶工单最近同步结果");
            settingService.put("kingdeeLastSyncStatus", status, "金蝶工单最近同步状态");
            writeSyncLog(started, status, 0, 0, message);
            throw new BusinessException(message);
        }
        writeSyncLog(started, status, total, inserted + updated, message);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("totalCount", total);
        result.put("insertedCount", inserted);
        result.put("updatedCount", updated);
        result.put("skippedCount", skipped);
        result.put("message", message);
        result.put("syncedAt", LocalDateTime.now().format(MINUTE_FMT));
        result.put("orderCount", workOrderMapper.selectCount(null));
        return result;
    }

    private void writeSyncLog(LocalDateTime started, String status, int total, int success, String message) {
        SyncLog logRow = new SyncLog();
        logRow.setSource("KINGDEE_WORK_ORDER");
        logRow.setDirection("pull");
        logRow.setStatus(status);
        logRow.setTotalCount(total);
        logRow.setSuccessCount(success);
        logRow.setMessage(message);
        logRow.setStartedAt(started);
        logRow.setFinishedAt(LocalDateTime.now());
        syncLogMapper.insert(logRow);
    }

    private List<JsonNode> fetchAllWorkOrders(String token) throws Exception {
        String path = workOrdersPath();
        // 金蝶生产订单一张工单对应多行明细（每个物料/工段一行）：
        // 注塑车间的每一行都单独作为一条工单拉取（同一工单号可出现多条），其它车间的明细不要
        List<JsonNode> all = new ArrayList<>();
        String dateFrom = settingService.get("kingdeeDateFrom", DEF_DATE_FROM);
        String dateTo = settingService.get("kingdeeDateTo", DEF_DATE_TO);
        String fromIso = dateFrom.length() <= 10 ? dateFrom + "T00:00:00Z" : dateFrom;
        String toIso = dateTo.length() <= 10 ? dateTo + "T23:59:59Z" : dateTo;
        String cursor = null;
        int page = 0;
        while (page < 500 && all.size() < 60000) {
            Map<String, String> query = new LinkedHashMap<>();
            query.put("lastModifiedAtFrom", fromIso);
            query.put("lastModifiedAtTo", toIso);
            query.put("limit", "500");
            if (cursor != null) query.put("cursor", cursor);
            String url = buildUrl(baseUrl(), path, query);
            JsonNode root = getJson(url, token);
            List<JsonNode> items = extractItems(root);
            if (items.isEmpty()) break;
            for (JsonNode item : items) {
                if (isInjectionWorkshop(item)) all.add(item);
            }
            String next = extractNextCursor(root);
            if (next == null || next.equals(cursor)) break;
            cursor = next;
            page++;
        }
        log.info("Kingdee work order rows pulled (workshop=注塑): {}", all.size());
        return all;
    }

    /** 只拉取工段/车间名称为注塑的金蝶生产工单 */
    private boolean isInjectionWorkshop(JsonNode item) {
        String workshop = clean(text(item, "FWorkShopID.FName", "FWorkShop", "F_Workshop", "FDeptId.FName", "车间"));
        return workshop != null && workshop.contains("注塑");
    }

    private String extractNextCursor(JsonNode root) {
        JsonNode target = root.has("data") && root.get("data").isObject() ? root.get("data") : root;
        for (String key : new String[]{"cursor", "nextCursor", "next_cursor", "nextStartRow", "nextRow", "nextOffset"}) {
            JsonNode v = target.get(key);
            if (v == null && root != target) v = root.get(key);
            if (v != null && !v.isNull()) {
                if (v.isTextual() && !v.asText().isBlank()) return v.asText().trim();
                if (v.isNumber()) return v.asText();
            }
        }
        JsonNode hasMore = target.get("hasMore");
        if (hasMore != null && hasMore.isBoolean() && !hasMore.asBoolean()) return null;
        return null;
    }

    private String rowKey(JsonNode item) {
        String billNo = text(item, "FBillNo", "BillNo", "orderNo", "工单号");
        String fid = text(item, "FID", "FId", "Fid", "id");
        String rowId = text(item, "FRowId", "FRowID", "FEntryId", "FDetailId", "FRowid");
        return (fid == null || fid.isBlank() ? String.valueOf(billNo) : fid) + ":" + (rowId == null || rowId.isBlank() ? "0" : rowId);
    }

    private List<String> fieldNames(JsonNode node) {
        List<String> keys = new ArrayList<>();
        if (node != null && node.isObject()) {
            java.util.Iterator<String> it = node.fieldNames();
            while (it.hasNext()) keys.add(it.next());
        }
        return keys;
    }

    private String upsertItem(JsonNode item, Map<String, String> materialNames) {
        String billNo = text(item, "FBillNo", "BillNo", "orderNo", "工单号");
        if (billNo == null || billNo.isBlank()) return "skipped";
        String fid = text(item, "FID", "FId", "Fid", "id");
        String rowId = text(item, "FRowId", "FRowID", "FEntryId", "FDetailId", "FRowid");
        String externalId = (fid == null || fid.isBlank() ? billNo : fid) + ":" + (rowId == null || rowId.isBlank() ? "0" : rowId);

        WorkOrder existing = workOrderMapper.selectOne(Wrappers.<WorkOrder>lambdaQuery()
                .eq(WorkOrder::getExternalId, externalId).last("LIMIT 1"));
        String orderNo = billNo;
        if (existing == null) {
            // 金蝶同一工单号可对应多条注塑明细行，只能按 externalId（FID:FRowId）唯一对应，不能按工单号兜底；
            // 日期范围清理走的是逻辑删除，旧行仍在表里占着 external_id 唯一键：按 external_id 找到并恢复，再正常更新
            WorkOrder softDeleted = workOrderMapper.selectAnyByExternalId(externalId);
            if (softDeleted != null) {
                workOrderMapper.restoreById(softDeleted.getId());
                softDeleted.setDeleted(0);
                existing = softDeleted;
            }
        }
        boolean creating = existing == null;
        WorkOrder wo = creating ? new WorkOrder() : existing;
        if (creating) {
            wo.setOrderNo(orderNo);
            wo.setDoneQty(BigDecimal.ZERO);
        }
        wo.setSource("KINGDEE");
        wo.setExternalId(externalId);
        String name = clean(text(item, "FMaterialId.FName", "MaterialName", "FName", "物料名称"));
        String spec = clean(text(item, "FMaterialId.FSpecification", "FSpecification", "Specification", "规格型号"));
        String materialNo = clean(text(item, "FMaterialId.FNumber", "FMaterialNumber", "FNumber", "物料编码"));
        if (name == null && materialNo != null && materialNames != null) name = materialNames.get(materialNo);
        String customer = clean(text(item, "FCustomerId.FName", "FCustId.FName", "FCustomer.FName", "CustomerName", "F_RJYW_Base_r7t.FName", "客户"));
        String mold = clean(text(item, "F_MJBH", "FMoldNo", "MoldNo", "模具编号"));
        String qty = text(item, "FQty", "Qty", "数量");
        String dateStr = text(item, "FConveyDate", "FDate", "FBillDate", "FCreateDate", "OrderDate", "单据日期");
        String statusCode = text(item, "FStatus", "业务状态码");
        String docStatus = text(item, "FDocumentStatus", "单据状态码");
        String saleOrderNo = clean(text(item, "FSaleOrderNo", "需求单据"));
        String workshop = clean(text(item, "FWorkShopID.FName", "FWorkShop", "F_Workshop", "FDeptId.FName", "车间"));
        String planStart = text(item, "FPlanStartDate", "F_PlanStartDate", "计划开工时间");
        String planFinish = text(item, "FPlanFinishDate", "F_PlanFinishDate", "计划完工时间");
        String sales = text(item, "FSaleOrgId.FName", "FSaler.FName", "销售");
        String process = workshop != null && !workshop.isBlank() ? ("车间 " + workshop) : text(item, "FProcess", "工艺");

        wo.setName(cut(name == null || name.isBlank() ? ("金蝶工单 " + billNo) : name, 128));
        Integer cavities = extractCavities(item, name, spec);
        if (cavities != null) wo.setCavities(cavities);
        wo.setModel(cut(spec == null ? "" : spec, 64));
        wo.setMaterial(cut(materialNo, 64));
        wo.setCustomer(cut(customer, 128));
        wo.setMold(mold == null ? "" : cut(mold, 500));
        wo.setWorkshop(cut(workshop, 64));
        wo.setReqQty(decimal(qty));
        wo.setOrderDate(parseDate(dateStr));
        wo.setSales(cut(sales, 64));
        wo.setProcess(cut(process, 64));
        String mappedStatus = mapStatus(statusCode, docStatus);
        LocalDate actualStart = parseDate(text(item, "FStartDate", "F_StartDate"));
        LocalDate actualFinish = parseDate(text(item, "FFinishDate", "F_FinishDate"));
        String repQty = text(item, "FRepQuaQty", "FCompletedQty");
        if (creating || !"已完工".equals(wo.getStatus())) {
            wo.setStatus(mappedStatus);
        }
        wo.setStartDate(actualStart);
        wo.setFinishDate(actualFinish);
        if (repQty != null && !repQty.isBlank()) {
            wo.setDoneQty(decimal(repQty));
        }
        StringBuilder remark = new StringBuilder();
        if (saleOrderNo != null && !saleOrderNo.isBlank()) remark.append("需求单据 ").append(saleOrderNo);
        if (workshop != null && !workshop.isBlank()) remark.append(remark.length() > 0 ? " · " : "").append("车间 ").append(workshop);
        if (planStart != null && !planStart.isBlank()) remark.append(remark.length() > 0 ? " · " : "").append("计划开工 ").append(planStart);
        if (planFinish != null && !planFinish.isBlank()) remark.append(remark.length() > 0 ? " · " : "").append("计划完工 ").append(planFinish);
        if (remark.length() > 0) wo.setRemark(cut(remark.toString(), 500));
        if (creating) workOrderMapper.insert(wo); else workOrderMapper.updateById(wo);
        return creating ? "inserted" : "updated";
    }

    /**
     * 模穴数：优先读取金蝶工单中的模穴数字段（字段名以集成中心实际返回为准），
     * 没有该字段时尝试从产品名称/规格中的“N穴 / 1出N”解析；仍取不到返回 null（不写死 1）。
     */
    private Integer extractCavities(JsonNode item, String name, String spec) {
        String raw = text(item, "FCavity", "FCavities", "F_Cavity", "F_CavityCount", "FCavityCount",
                "FMoldCavities", "FMouldCavities", "F_MouldCavity", "FMoldCavityQty", "F_MJXS", "FMJXS",
                "F模穴数", "F穴数", "F_CavityNum", "F_CavityQty");
        Integer fromField = parseCavity(raw);
        if (fromField != null) return fromField;
        for (String txt : new String[]{name, spec}) {
            if (txt == null || txt.isBlank()) continue;
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+)\\s*穴").matcher(txt);
            if (m.find()) {
                Integer v = parseCavity(m.group(1));
                if (v != null) return v;
            }
            m = java.util.regex.Pattern.compile("1\\s*出\\s*(\\d+)").matcher(txt);
            if (m.find()) {
                Integer v = parseCavity(m.group(1));
                if (v != null) return v;
            }
        }
        return null;
    }

    private Integer parseCavity(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            String s = raw.trim();
            if (s.endsWith(".0")) s = s.substring(0, s.length() - 2);
            int v = Integer.parseInt(s);
            return v > 0 && v <= 128 ? v : null;
        } catch (Exception e) {
            return null;
        }
    }

    private String mapStatus(String statusCode, String docStatus) {
        String code = statusCode == null ? "" : statusCode.trim();
        if (code.endsWith(".0")) code = code.substring(0, code.length() - 2);
        switch (code) {
            case "4" -> { return "生产中"; }
            case "5", "6", "7" -> { return "已完工"; }
            case "1", "2", "3" -> { return "待开工"; }
            default -> { }
        }
        if ("C".equalsIgnoreCase(docStatus) || "已审核".equals(docStatus)) return "待开工";
        return "待开工";
    }

    private String acquireToken() {
        String clientId = trim(settingService.get("kingdeeClientId", ""));
        String clientSecret = trim(settingService.get("kingdeeClientSecret", ""));
        if (clientId.isBlank() || clientSecret.isBlank()) {
            String staticToken = trim(settingService.get("kingdeeToken", ""));
            if (!staticToken.isBlank()) return staticToken;
            throw new BusinessException("请先配置金蝶集成凭证：client_id 和 client_secret（或直接填写访问令牌）");
        }
        String baseUrl = baseUrl();
        String tokenPath = settingService.get("kingdeeTokenUrl", DEF_TOKEN_URL);
        String endpoint = tokenPath.startsWith("http://") || tokenPath.startsWith("https://") ? tokenPath : buildUrl(baseUrl, tokenPath, null);
        try {
            ObjectNode payload = objectMapper.createObjectNode();
            payload.put("client_id", clientId);
            payload.put("client_secret", clientSecret);
            HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(20))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String body = resp.body() == null ? "" : resp.body();
            if (resp.statusCode() >= 400) {
                throw new BusinessException("获取金蝶集成访问令牌失败（HTTP " + resp.statusCode() + "）：" + snippet(body));
            }
            JsonNode root = objectMapper.readTree(body);
            String token = findToken(root);
            if (token == null || token.isBlank()) {
                throw new BusinessException("令牌接口返回中没有找到 token 字段：" + snippet(body));
            }
            return token;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException("获取金蝶集成访问令牌失败：" + e.getMessage());
        }
    }

    private String findToken(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (node.isObject()) {
            for (String key : new String[]{"access_token", "accessToken", "token", "appToken", "app_token"}) {
                JsonNode v = node.get(key);
                if (v != null && v.isTextual() && !v.asText().isBlank()) return v.asText();
            }
            for (String nested : new String[]{"data", "result", "token"}) {
                JsonNode v = node.get(nested);
                String found = findToken(v);
                if (found != null) return found;
            }
        }
        return null;
    }

    private JsonNode getJson(String url, String token) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(30))
                    .header("Accept", "application/json")
                    .GET();
            if (token != null && !token.isBlank()) {
                String header = settingService.get("kingdeeAuthHeader", DEF_AUTH_HEADER);
                String prefix = settingService.get("kingdeeAuthPrefix", DEF_AUTH_PREFIX);
                builder.header(header.isBlank() ? DEF_AUTH_HEADER : header, prefix + token);
            }
            HttpResponse<String> resp = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String body = resp.body() == null ? "" : resp.body();
            if (resp.statusCode() >= 400) {
                String hint = resp.statusCode() == 401 ? "（认证失败，请核对令牌接口/鉴权头格式与凭证是否匹配）" : "";
                throw new BusinessException("金蝶集成接口返回 HTTP " + resp.statusCode() + hint + "：" + snippet(body));
            }
            return objectMapper.readTree(body);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException("调用金蝶集成接口失败：" + e.getMessage());
        }
    }

    private List<JsonNode> extractItems(JsonNode root) {
        List<JsonNode> list = new ArrayList<>();
        JsonNode arr = findArray(root, 0);
        if (arr != null) for (JsonNode n : arr) list.add(n);
        return list;
    }

    private JsonNode findArray(JsonNode node, int depth) {
        if (node == null || depth > 4) return null;
        if (node.isArray()) return node;
        if (node.isObject()) {
            for (String key : new String[]{"items", "records", "list", "rows", "data", "result", "results", "content"}) {
                JsonNode v = node.get(key);
                if (v != null && v.isArray()) return v;
            }
            for (String key : new String[]{"data", "result", "results", "payload"}) {
                JsonNode v = node.get(key);
                JsonNode found = findArray(v, depth + 1);
                if (found != null) return found;
            }
        }
        return null;
    }

    private Integer extractNextCursor(JsonNode root, int current) {
        JsonNode target = root.has("data") && root.get("data").isObject() ? root.get("data") : root;
        for (String key : new String[]{"cursor", "nextCursor", "next_cursor", "nextStartRow", "nextRow", "nextOffset"}) {
            JsonNode v = target.get(key);
            if (v == null && root != target) v = root.get(key);
            if (v != null && !v.isNull()) {
                if (v.isNumber()) return v.asInt();
                if (v.isTextual() && !v.asText().isBlank()) {
                    String txt = v.asText().trim();
                    try { return Integer.parseInt(txt); } catch (Exception ignored) { return null; }
                }
            }
        }
        JsonNode hasMore = target.get("hasMore");
        if (hasMore != null && hasMore.isBoolean() && !hasMore.asBoolean()) return null;
        JsonNode total = target.get("total");
        if (total != null && total.isNumber()) {
            // 仅当平台明确支持 startRow 偏移分页时才继续，避免不支持的接口重复返回第一页
            JsonNode startRow = target.get("startRow");
            int pageSize = target.has("pageSize") && target.get("pageSize").isNumber() ? target.get("pageSize").asInt() : 50;
            if (startRow != null && startRow.isNumber()) {
                int next = startRow.asInt() + pageSize;
                return next < total.asInt() ? next : null;
            }
        }
        return null;
    }

    private String text(JsonNode node, String... keys) {
        if (node == null || !node.isObject()) return null;
        for (String key : keys) {
            JsonNode v = node.get(key);
            if (v == null && key.contains(".")) {
                String[] parts = key.split("\\.");
                JsonNode cur = node;
                for (String p : parts) {
                    if (cur == null || !cur.isObject()) { cur = null; break; }
                    JsonNode next = cur.get(p);
                    if (next == null) {
                        java.util.Iterator<String> it = cur.fieldNames();
                        while (it.hasNext()) {
                            String fn = it.next();
                            if (fn.equalsIgnoreCase(p)) { next = cur.get(fn); break; }
                        }
                    }
                    cur = next;
                }
                v = cur;
            }
            if (v == null) {
                java.util.Iterator<String> it = node.fieldNames();
                while (it.hasNext()) {
                    String fn = it.next();
                    if (fn.equalsIgnoreCase(key)) { v = node.get(fn); break; }
                }
            }
            if (v != null && !v.isNull()) {
                if (v.isTextual() || v.isNumber() || v.isBoolean()) {
                    String s = v.asText();
                    if (!s.isBlank()) return s;
                } else if (v.isObject()) {
                    for (String sub : new String[]{"FName", "name", "Name", "FNumber", "value", "id"}) {
                        JsonNode sv = v.get(sub);
                        if (sv != null && !sv.isNull() && !sv.asText().isBlank()) return sv.asText();
                    }
                }
            }
        }
        return null;
    }

    private BigDecimal decimal(String s) {
        if (s == null || s.isBlank()) return BigDecimal.ZERO;
        try { return new BigDecimal(s.trim()); } catch (Exception e) { return BigDecimal.ZERO; }
    }

    private String clean(String s) {
        if (s == null) return null;
        String v = s.trim();
        return (v.isEmpty() || "/".equals(v) || "-".equals(v)) ? null : v;
    }

    private String cut(String s, int maxLen) {
        if (s == null) return null;
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }

    private LocalDate parseDate(String s) {
        if (s == null || s.isBlank()) return null;
        String v = s.trim();
        try {
            if (v.length() >= 10 && v.charAt(4) == '-') return LocalDate.parse(v.substring(0, 10));
        } catch (Exception ignored) { }
        for (String pattern : new String[]{"yyyy/MM/dd", "yyyyMMdd", "yyyy.MM.dd"}) {
            try { return LocalDate.parse(v.length() > 10 ? v.substring(0, 10) : v, DateTimeFormatter.ofPattern(pattern)); } catch (Exception ignored) { }
        }
        return null;
    }

    private String baseUrl() {
        String base = settingService.get("kingdeeBaseUrl", DEF_BASE_URL).trim();
        return base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
    }

    private String workOrdersPath() {
        String p = settingService.get("kingdeeWorkOrdersPath", DEF_WORK_ORDERS_PATH).trim();
        return p.startsWith("/") ? p : "/" + p;
    }

    private String buildUrl(String base, String path, Map<String, String> query) {
        String url = path.startsWith("http://") || path.startsWith("https://") ? path : base + (path.startsWith("/") ? path : "/" + path);
        if (query != null && !query.isEmpty()) {
            StringBuilder sb = new StringBuilder(url);
            sb.append(url.contains("?") ? "&" : "?");
            boolean first = true;
            for (Map.Entry<String, String> e : query.entrySet()) {
                if (!first) sb.append("&");
                sb.append(URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8)).append("=")
                        .append(URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8));
                first = false;
            }
            return sb.toString();
        }
        return url;
    }

    private String snippet(String body) {
        String s = body == null ? "" : body.replaceAll("\\s+", " ").trim();
        return s.length() > 300 ? s.substring(0, 300) + "…" : s;
    }

    private String trimToDefault(Object o, String def) {
        String s = trim(o);
        return s.isBlank() ? def : s;
    }

    private String trim(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }
}