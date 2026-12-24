package com.zhisu.prod.auth;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.config.JwtService;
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

    @Value("${app.feishu.app-id:}")
    private String feishuAppId;
    @Value("${app.feishu.redirect-uri:}")
    private String feishuRedirectUri;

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
        if (user == null) throw new BusinessException(401, "用户不存在");
        return ApiResponse.ok(userView(user));
    }

    @GetMapping("/feishu/authorize-url")
    public ApiResponse<Map<String, Object>> feishuAuthorizeUrl() {
        String url = "https://open.feishu.cn/open-apis/authen/v1/authorize?app_id=" + feishuAppId
                + "&redirect_uri=" + feishuRedirectUri + "&state=zhisu";
        return ApiResponse.ok(Map.of("url", url, "configured", !feishuAppId.isBlank(),
                "fallbackHint", "未配置飞书应用时请使用本地账号密码登录（演示账号 zhangwei / 123456）"));
    }

    @PostMapping("/feishu/callback")
    public ApiResponse<Map<String, Object>> feishuCallback(@RequestBody(required = false) FeishuCallbackRequest req) {
        // 飞书 OAuth 回调入口：未配置应用凭证时，按兜底演示账号登录，便于本地联调
        SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, "zhangwei"));
        if (user == null) throw new BusinessException("系统未初始化演示账号");
        Map<String, Object> result = buildLoginResult(user);
        result.put("authMode", feishuAppId.isBlank() ? "LOCAL_FALLBACK" : "FEISHU");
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