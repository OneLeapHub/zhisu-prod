package com.zhisu.prod.integration;

import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.config.JwtService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequiredArgsConstructor
public class HubAuthController {
    private final HubIdentityService identityService;
    private final JwtService jwtService;

    @Data
    public static class TicketRequest {
        @NotBlank(message = "票据不能为空")
        private String ticket;
    }

    @Data
    public static class RoleUpdateRequest {
        @NotBlank(message = "identityKey 不能为空")
        private String identityKey;
        @NotBlank(message = "角色不能为空")
        private String role;
    }

    /**
     * 第 4 条入口：前端捕获 /#ticket= 后调用本接口验票并建立本地会话。
     */
    @PostMapping("/api/v1/auth/ticket")
    public ApiResponse<Map<String, Object>> ticketLogin(@Valid @RequestBody TicketRequest req) {
        try {
            IntegrationIdentity identity = identityService.loginByTicket(req.getTicket());
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("token", jwtService.createToken(
                    identity.getIdentityKey(), identity.getLocalRole(), identity.getDisplayName()));
            result.put("expiresIn", 12 * 3600);
            result.put("user", identityService.identityView(identity));
            result.put("authMode", "HUB");
            return ApiResponse.ok(result);
        } catch (HubClient.HubApiException e) {
            throw new BusinessException(e.getStatus(), e.getBizCode(), e.getMessage());
        }
    }

    @GetMapping("/api/v1/admin/integration-identities")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<List<Map<String, Object>>> identities() {
        return ApiResponse.ok(identityService.listIdentities());
    }

    @GetMapping("/api/v1/admin/integration-identities/summary")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Map<String, Object>> summary() {
        return ApiResponse.ok(identityService.identitySummary());
    }

    @PutMapping("/api/v1/admin/integration-identities/role")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Map<String, Object>> updateRole(@Valid @RequestBody RoleUpdateRequest req) {
        try {
            return ApiResponse.ok(identityService.updateLocalRole(req.getIdentityKey(), req.getRole()));
        } catch (HubClient.HubApiException e) {
            throw new BusinessException(e.getStatus(), e.getBizCode(), e.getMessage());
        }
    }

    @PostMapping("/api/v1/admin/integration-identities/sync")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Map<String, Object>> syncNow() {
        try {
            return ApiResponse.ok(identityService.syncAllProfiles());
        } catch (HubClient.HubApiException e) {
            throw new BusinessException(e.getStatus(), e.getBizCode(), e.getMessage());
        }
    }

    @PostMapping("/api/v1/admin/integration-identities/report")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Map<String, Object>> reportNow() {
        try {
            int accepted = identityService.reportRoles();
            return ApiResponse.ok(Map.of("accepted", accepted));
        } catch (HubClient.HubApiException e) {
            throw new BusinessException(e.getStatus(), e.getBizCode(), e.getMessage());
        }
    }
}