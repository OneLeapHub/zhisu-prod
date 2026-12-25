package com.zhisu.prod.auth;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.config.JwtService;
import com.zhisu.prod.integration.HubIdentityService;
import com.zhisu.prod.integration.IntegrationIdentity;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class AuthController {
    private final SysUserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final HubIdentityService hubIdentityService;
    private final FeishuOAuthService feishuOAuthService;

    @Data
    public static class LoginRequest {
        @NotBlank(message = "用户名不能为空")
        private String username;
        @NotBlank(message = "密码不能为空")
        private String password;
    }

    @Data
    public static class FeishuCallbackRequest {
        private String code;
        private String state;
    }

    @PostMapping("/login")
    public ApiResponse<Map<String, Object>> login(@Valid @RequestBody LoginRequest req) {
        SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery()
                .eq(SysUser::getUsername, req.getUsername()).eq(SysUser::getStatus, 1));
        if (user == null || !passwordEncoder.matches(req.getPassword(), user.getPassword())) {
            throw new BusinessException(401, "用户名或密码错误");
        }
        return ApiResponse.ok(buildLoginResult(user));
    }

    @GetMapping("/me")
    public ApiResponse<Map<String, Object>> me() {
        String username = String.valueOf(SecurityContextHolder.getContext().getAuthentication().getName());
        SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, username));
        if (user != null) return ApiResponse.ok(userView(user));
        IntegrationIdentity identity = hubIdentityService.findActive(username);
        if (identity != null) return ApiResponse.ok(hubIdentityService.identityView(identity));
        throw new BusinessException(401, "用户不存在或已停用");
    }

    @GetMapping("/feishu/meta")
    public ApiResponse<Map<String, Object>> feishuMeta(HttpServletRequest request,
                                                       @RequestParam(required = false) String origin) {
        return ApiResponse.ok(feishuOAuthService.meta(request, origin));
    }

    @GetMapping("/feishu/authorize-url")
    public ApiResponse<Map<String, Object>> feishuAuthorizeUrl(HttpServletRequest request,
                                                               @RequestParam(required = false) String origin) {
        return ApiResponse.ok(feishuOAuthService.authorizeUrl(request, origin));
    }

    @GetMapping("/feishu/callback")
    public ResponseEntity<Void> feishuCallbackPage(HttpServletRequest request,
                                                   @RequestParam(required = false) String code,
                                                   @RequestParam(required = false) String state,
                                                   @RequestParam(required = false) String error,
                                                   @RequestParam(name = "error_description", required = false) String errorDescription) {
        String target = feishuOAuthService.callbackRedirect(code, state, error, errorDescription, request);
        return ResponseEntity.status(302).location(URI.create(target)).build();
    }

    @PostMapping("/feishu/callback")
    public ApiResponse<Map<String, Object>> feishuCallback(@RequestBody(required = false) FeishuCallbackRequest req) {
        String code = req == null ? null : req.getCode();
        String state = req == null ? null : req.getState();
        SysUser user = feishuOAuthService.loginByCode(code, state);
        Map<String, Object> result = buildLoginResult(user);
        result.put("authMode", "FEISHU");
        return ApiResponse.ok(result);
    }

    @PostMapping("/logout")
    public ApiResponse<Void> logout() {
        return ApiResponse.ok();
    }

    private Map<String, Object> buildLoginResult(SysUser user) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("token", jwtService.createToken(user.getUsername(), user.getRole(), user.getDisplayName()));
        result.put("expiresIn", 12 * 3600);
        result.put("user", userView(user));
        return result;
    }

    public static Map<String, Object> userView(SysUser user) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", user.getId());
        view.put("username", user.getUsername());
        view.put("displayName", user.getDisplayName());
        view.put("role", user.getRole());
        view.put("department", user.getDepartment());
        view.put("avatar", user.getAvatar());
        return view;
    }
}