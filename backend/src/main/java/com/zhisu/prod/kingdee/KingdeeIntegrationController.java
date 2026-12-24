package com.zhisu.prod.kingdee;

import com.zhisu.prod.common.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/kingdee")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('STAT','ADMIN')")
public class KingdeeIntegrationController {
    private final KingdeeIntegrationService service;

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
        return ApiResponse.ok(service.syncWorkOrders());
    }
}