package com.zhisu.prod.feishu;

import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.system.SettingService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/admin/feishu")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
public class FeishuBitableController {
    private final FeishuBitableService feishuService;
    private final SettingService settingService;

    @GetMapping("/config")
    public ApiResponse<Map<String, Object>> config() {
        return ApiResponse.ok(feishuService.configView());
    }

    @PutMapping("/config")
    public ApiResponse<Map<String, Object>> saveConfig(@RequestBody Map<String, Object> body) {
        String appId = str(body.get("appId")).trim();
        String appSecret = str(body.get("appSecret")).trim();
        String rawToken = str(body.get("appToken")).trim();
        String tableId = str(body.get("tableId")).trim();
        String tableName = str(body.get("tableName")).trim();
        if (appId.isBlank()) throw new BusinessException("飞书 App ID 不能为空");
        if (appSecret.isBlank() && feishuService.appSecret().isBlank()) {
            throw new BusinessException("飞书 App Secret 不能为空");
        }
        String appToken = FeishuBitableService.normalizeAppToken(rawToken);
        settingService.put("feishuAppId", appId, "飞书应用 App ID");
        if (!appSecret.isBlank() && !"******".equals(appSecret)) {
            settingService.put("feishuAppSecret", appSecret, "飞书应用 App Secret");
        }
        if (!appToken.isBlank()) {
            if (tableId.isBlank()) tableId = FeishuBitableService.parseTableIdFromUrl(rawToken);
            settingService.put("feishuBitableAppToken", appToken, "飞书多维表格 app_token");
            settingService.put("feishuBitableTableId", tableId, "飞书多维表格数据表 ID");
            settingService.put("feishuBitableTableName", tableName.isBlank() ? "注塑工作明细" : tableName, "飞书多维表格数据表名称");
        }
        return ApiResponse.ok(feishuService.configView());
    }

    @PostMapping("/tables")
    public ApiResponse<List<Map<String, Object>>> tables(@RequestBody(required = false) Map<String, Object> body) throws Exception {
        Map<String, Object> req = body == null ? Map.of() : body;
        String appId = pick(req.get("appId"), feishuService.appId());
        String appSecret = pick(req.get("appSecret"), feishuService.appSecret());
        String appToken = pick(req.get("appToken"), feishuService.appToken());
        return ApiResponse.ok(feishuService.listTables(appId, appSecret, appToken));
    }

    @PostMapping("/views")
    public ApiResponse<List<Map<String, Object>>> remoteViews(@RequestBody(required = false) Map<String, Object> body) throws Exception {
        Map<String, Object> req = body == null ? Map.of() : body;
        String appId = pick(req.get("appId"), feishuService.appId());
        String appSecret = pick(req.get("appSecret"), feishuService.appSecret());
        String appToken = pick(req.get("appToken"), feishuService.appToken());
        String tableId = pick(req.get("tableId"), feishuService.tableId());
        return ApiResponse.ok(feishuService.listViews(appId, appSecret, appToken, tableId));
    }

    @PostMapping("/test")
    public ApiResponse<Map<String, Object>> test(@RequestBody(required = false) Map<String, Object> body) throws Exception {
        Map<String, Object> req = body == null ? Map.of() : body;
        String appId = pick(req.get("appId"), feishuService.appId());
        String appSecret = pick(req.get("appSecret"), feishuService.appSecret());
        String appToken = pick(req.get("appToken"), feishuService.appToken());
        Map<String, Object> result = feishuService.testConnection(appId, appSecret, appToken);
        result.put("appToken", FeishuBitableService.normalizeAppToken(appToken));
        return ApiResponse.ok(result);
    }

    @PostMapping("/sync")
    public ApiResponse<Map<String, Object>> sync(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> req = body == null ? Map.of() : body;
        String tableId = str(req.get("tableId")).trim();
        String tableName = str(req.get("tableName")).trim();
        if (tableId.isBlank()) tableId = feishuService.tableId();
        if (tableName.isBlank()) tableName = feishuService.tableName();
        Map<String, Object> result = feishuService.sync(feishuService.appId(), feishuService.appSecret(),
                feishuService.appToken(), tableId, tableName);
        Map<String, Object> merged = new LinkedHashMap<>(result);
        merged.put("config", feishuService.configView());
        return ApiResponse.ok(merged);
    }

    @GetMapping("/views")
    public ApiResponse<List<Map<String, Object>>> views() {
        return ApiResponse.ok(feishuService.views());
    }

    @GetMapping("/records")
    public ApiResponse<Map<String, Object>> records(@RequestParam(required = false) String keyword,
                                                    @RequestParam(required = false) String viewId,
                                                    @RequestParam(required = false, defaultValue = "200") int limit) {
        return ApiResponse.ok(feishuService.records(keyword, limit, viewId));
    }

    private String pick(Object value, String fallback) {
        String s = str(value).trim();
        return s.isBlank() || "******".equals(s) ? fallback : s;
    }

    private String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }
}