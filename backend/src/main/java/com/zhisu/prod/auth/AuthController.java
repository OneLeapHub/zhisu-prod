package com.zhisu.prod.auth;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.config.JwtService;
import com.zhisu.prod.integration.HubIdentityService;
import com.zhisu.prod.integration.IntegrationIdentity;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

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

    @Value("${app.hub.base-url:http://8.136.125.31:3100}")
    private String hubBaseUrl;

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

    @GetMapping("/feishu/authorize-url")
    public ApiResponse<Map<String, Object>> feishuAuthorizeUrl() {
        String base = hubBaseUrl == null ? "" : hubBaseUrl.trim();
        if (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        // 直接进入「集成中心 · 使用飞书登录」授权链路：未登录飞书时浏览器会跳到飞书授权页，
        // 授权完成回到集成中心首页，点本应用卡片由集成中心签发一次性票据并带 /#ticket= 打开本系统
        String url = base.isBlank() ? "" : base + "/api/v1/auth/feishu/start?next=%2F";
        return ApiResponse.ok(Map.of("url", url, "configured", !url.isBlank(),
                "fallbackHint", "请前往集成中心，使用飞书账号授权登录后点击本应用卡片进入（由集成中心签发一次性票据）"));
    }

    @PostMapping("/feishu/callback")
    public ApiResponse<Map<String, Object>> feishuCallback(@RequestBody(required = false) FeishuCallbackRequest req) {
        // 身份与票据统一归集成中心，本系统不再提供飞书 OAuth 回调或本地兜底登录
        throw new BusinessException(403, "请从集成中心应用入口使用一次性票据登录");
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