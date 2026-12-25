package com.zhisu.prod.kingdee;

import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.plan.PlanWorkOrderSyncService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/kingdee")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('STAT','ADMIN')")
public class KingdeeIntegrationController {
    private final KingdeeIntegrationService service;
    private final PlanWorkOrderSyncService planWorkOrderSyncService;

    @GetMapping("/config")
    public ApiResponse<Map<String, Object>> config() {
        return ApiResponse.ok(service.getConfig());
    }

    @PutMapping("/config")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Map<String, Object>> saveConfig(@RequestBody Map<String, Object> body) {
        return ApiResponse.ok(service.saveConfig(body));
    }

    @PostMapping("/test")
    public ApiResponse<Map<String, Object>> test() {
        return ApiResponse.ok(service.testConnection());
    }

    @PostMapping("/work-orders/sync")
    public ApiResponse<Map<String, Object>> syncWorkOrders() {
        Map<String, Object> result = new LinkedHashMap<>(service.syncWorkOrders());
        // 金蝶工单拉取完成后，自动串联同步排产编制的可用工单
        try {
            Map<String, Object> planResult = planWorkOrderSyncService.syncFromWorkOrders();
            result.put("planWorkOrderTotal", planResult.get("totalCount"));
            result.put("planWorkOrderMessage", planResult.get("message"));
        } catch (Exception e) {
            result.put("planWorkOrderMessage", "可用工单同步失败：" + e.getMessage());
        }
        return ApiResponse.ok(result);
    }
}