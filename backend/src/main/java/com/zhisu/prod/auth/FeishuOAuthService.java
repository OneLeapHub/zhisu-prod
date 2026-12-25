package com.zhisu.prod.auth;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.feishu.FeishuBitableService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 飞书账号 OAuth 登录：
 * 1. 跳转飞书开放平台网页授权；
 * 2. 回调拿到 code 后换取 user_access_token 和用户身份；
 * 3. 按 feishu_open_id 绑定或创建本地用户并签发系统 JWT。
 */
@Service
@RequiredArgsConstructor
public class FeishuOAuthService {
    private static final String FEISHU_HOST = "https://open.feishu.cn";
    private static final String AUTHORIZE_PATH = "/open-apis/authen/v1/authorize";
    private static final String APP_TOKEN_PATH = "/open-apis/auth/v3/app_access_token/internal";
    private static final String USER_TOKEN_PATH = "/open-apis/authen/v1/oidc/access_token";
    private static final long STATE_TTL_MILLIS = 10 * 60 * 1000L;

    private final FeishuBitableService feishuBitableService;
    private final SysUserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final ObjectMapper objectMapper;

    @Value("${app.feishu.redirect-uri:}")
    private String configuredRedirectUri;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final Map<String, StateEntry> stateStore = new ConcurrentHashMap<>();
    private volatile String appAccessToken;
    private volatile long appAccessTokenExpireAt;
    private volatile String appTokenCacheKey;

    private record StateEntry(String origin, long expireAt) {}

    public Map<String, Object> meta(HttpServletRequest request, String requestedOrigin) {
        String appId = safe(feishuBitableService.appId());
        String appSecret = safe(feishuBitableService.appSecret());
        String origin = resolveFrontendOrigin(requestedOrigin, request);
        String redirectUri = resolveRedirectUri(request);
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("configured", !appId.isBlank() && !appSecret.isBlank());
        meta.put("appId", appId);
        meta.put("redirectUri", redirectUri);
        meta.put("frontendOrigin", origin);
        return meta;
    }

    public Map<String, Object> authorizeUrl(HttpServletRequest request, String requestedOrigin) {
        String appId = safe(feishuBitableService.appId());
        String appSecret = safe(feishuBitableService.appSecret());
        if (appId.isBlank() || appSecret.isBlank()) {
            throw new BusinessException(503, "尚未配置飞书应用：请管理员在「系统管理 → 飞书集成」填写飞书 App ID 和 App Secret");
        }
        cleanupStates();
        String origin = resolveFrontendOrigin(requestedOrigin, request);
        String redirectUri = resolveRedirectUri(request);
        String state = UUID.randomUUID().toString().replace("-", "");
        stateStore.put(state, new StateEntry(origin, System.currentTimeMillis() + STATE_TTL_MILLIS));

        String url = FEISHU_HOST + AUTHORIZE_PATH
                + "?app_id=" + enc(appId)
                + "&redirect_uri=" + enc(redirectUri)
                + "&state=" + enc(state)
                + "&response_type=code";
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("url", url);
        result.put("configured", true);
        result.put("redirectUri", redirectUri);
        result.put("state", state);
        return result;
    }

    /** 飞书授权页会 302 回后端此地址，这里原样转给前端页面，由前端调用 POST 换登录态。 */
    public String callbackRedirect(String code, String state, String error, String errorDescription,
                                   HttpServletRequest request) {
        String origin = originForState(state);
        if (origin == null) origin = resolveFrontendOrigin(null, request);
        if (StringUtils.hasText(error)) {
            return origin + "/login?feishuError=" + enc(
                    StringUtils.hasText(errorDescription) ? errorDescription : ("飞书授权失败：" + error));
        }
        if (!StringUtils.hasText(code) || !StringUtils.hasText(state)) {
            return origin + "/login?feishuError=" + enc("飞书授权回调缺少 code 或 state");
        }
        StateEntry entry = stateStore.get(state);
        if (entry == null || entry.expireAt() < System.currentTimeMillis()) {
            return origin + "/login?feishuError=" + enc("飞书登录会话已过期，请重新点击飞书登录");
        }
        return entry.origin() + "/login?code=" + enc(code) + "&state=" + enc(state);
    }

    public SysUser loginByCode(String code, String state) {
        if (!StringUtils.hasText(code)) throw new BusinessException(400, "缺少飞书授权 code");
        StateEntry entry = StringUtils.hasText(state) ? stateStore.remove(state) : null;
        if (entry == null) throw new BusinessException(401, "飞书登录状态已失效，请重新登录");
        if (entry.expireAt() < System.currentTimeMillis()) throw new BusinessException(401, "飞书登录已过期，请重新登录");

        JsonNode profile = exchangeCodeForProfile(code);
        String openId = text(profile, "open_id");
        if (openId.isBlank()) {
            String userId = text(profile, "user_id");
            String unionId = text(profile, "union_id");
            openId = !userId.isBlank() ? userId : unionId;
        }
        if (openId.isBlank()) throw new BusinessException(401, "飞书未返回可用的用户身份标识");
        String displayName = text(profile, "name");
        if (displayName.isBlank()) displayName = text(profile, "en_name");
        String avatar = text(profile, "avatar_url");
        return findOrCreateLocalUser(openId, displayName, avatar);
    }

    private SysUser findOrCreateLocalUser(String openId, String displayName, String avatarUrl) {
        List<SysUser> bound = userMapper.selectList(Wrappers.<SysUser>lambdaQuery()
                .eq(SysUser::getFeishuOpenId, openId));
        SysUser user = bound.isEmpty() ? null : bound.get(0);

        // 兼容已有的本地账号：如果姓名唯一且尚未绑定飞书，则首次飞书登录自动绑定，保留原角色。
        if (user == null && StringUtils.hasText(displayName)) {
            List<SysUser> byName = userMapper.selectList(Wrappers.<SysUser>lambdaQuery()
                    .eq(SysUser::getDisplayName, displayName)
                    .isNull(SysUser::getFeishuOpenId));
            if (byName.size() == 1) user = byName.get(0);
        }

        String safeAvatar = avatarUrl != null && avatarUrl.length() <= 255 ? avatarUrl : null;
        if (user == null) {
            String suffix = openId.replaceAll("[^A-Za-z0-9]", "");
            if (suffix.length() > 20) suffix = suffix.substring(suffix.length() - 20);
            if (suffix.isBlank()) suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            String username = uniqueUsername("fs_" + suffix);
            user = new SysUser();
            user.setUsername(username);
            user.setPassword(passwordEncoder.encode("feishu-" + UUID.randomUUID()));
            user.setDisplayName(StringUtils.hasText(displayName) ? truncate(displayName, 64) : "飞书用户" + suffix.substring(Math.max(0, suffix.length() - 4)));
            user.setRole("EMPLOYEE");
            user.setFeishuOpenId(truncate(openId, 128));
            user.setAvatar(safeAvatar);
            user.setStatus(1);
            userMapper.insert(user);
            return user;
        }

        if (user.getStatus() == null || user.getStatus() != 1) {
            throw new BusinessException(403, "该飞书账号对应的系统账号已停用，请联系管理员");
        }
        boolean changed = false;
        if (!openId.equals(user.getFeishuOpenId())) {
            user.setFeishuOpenId(truncate(openId, 128));
            changed = true;
        }
        if (safeAvatar != null && !safeAvatar.equals(user.getAvatar())) {
            user.setAvatar(safeAvatar);
            changed = true;
        }
        if (StringUtils.hasText(displayName) && !displayName.equals(user.getDisplayName())) {
            user.setDisplayName(truncate(displayName, 64));
            changed = true;
        }
        if (changed) userMapper.updateById(user);
        return user;
    }

    private String uniqueUsername(String base) {
        String candidate = truncate(base, 56);
        int n = 1;
        while (userMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, candidate)) > 0) {
            n++;
            candidate = truncate(base, 50) + "_" + n;
        }
        return candidate;
    }

    private JsonNode exchangeCodeForProfile(String code) {
        String appId = safe(feishuBitableService.appId());
        String appSecret = safe(feishuBitableService.appSecret());
        if (appId.isBlank() || appSecret.isBlank()) {
            throw new BusinessException(503, "尚未配置飞书应用 App ID / App Secret");
        }
        try {
            String appToken = appAccessToken(appId, appSecret);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("grant_type", "authorization_code");
            body.put("code", code);
            HttpRequest req = HttpRequest.newBuilder(URI.create(FEISHU_HOST + USER_TOKEN_PATH))
                    .timeout(Duration.ofSeconds(15))
                    .header("Authorization", "Bearer " + appToken)
                    .header("Content-Type", "application/json; charset=utf-8")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode json = objectMapper.readTree(resp.body() == null ? "{}" : resp.body());
            int codeValue = json.path("code").asInt(resp.statusCode() == 200 ? -1 : resp.statusCode());
            if (resp.statusCode() != 200 || codeValue != 0) {
                String msg = json.path("msg").asText("飞书授权换取用户信息失败");
                throw new BusinessException(401, "飞书授权失败：" + msg);
            }
            JsonNode data = json.path("data");
            if (data.isMissingNode() || data.isNull()) throw new BusinessException(401, "飞书授权响应缺少用户信息");
            return data;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(502, "调用飞书授权接口失败：" + e.getMessage());
        }
    }

    private String appAccessToken(String appId, String appSecret) throws Exception {
        String cacheKey = sha256(appId + ":" + appSecret);
        if (appAccessToken != null && cacheKey.equals(appTokenCacheKey)
                && System.currentTimeMillis() < appAccessTokenExpireAt) {
            return appAccessToken;
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("app_id", appId);
        body.put("app_secret", appSecret);
        HttpRequest req = HttpRequest.newBuilder(URI.create(FEISHU_HOST + APP_TOKEN_PATH))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/json; charset=utf-8")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        JsonNode json = objectMapper.readTree(resp.body() == null ? "{}" : resp.body());
        if (resp.statusCode() != 200 || json.path("code").asInt(-1) != 0) {
            throw new BusinessException(502, "飞书应用凭证校验失败：" + json.path("msg").asText("请检查 App ID / App Secret"));
        }
        String token = json.path("app_access_token").asText("");
        if (token.isBlank()) throw new BusinessException(502, "飞书未返回 app_access_token");
        int expire = json.path("expire").asInt(7200);
        appAccessToken = token;
        appTokenCacheKey = cacheKey;
        appAccessTokenExpireAt = System.currentTimeMillis() + Math.max(60, expire - 120) * 1000L;
        return token;
    }

    private String resolveRedirectUri(HttpServletRequest request) {
        String configured = safe(configuredRedirectUri);
        if (!configured.isBlank()) return configured;
        return requestBase(request) + "/api/v1/auth/feishu/callback";
    }

    private String resolveFrontendOrigin(String requestedOrigin, HttpServletRequest request) {
        String backendOrigin = requestBase(request);
        String candidate = safe(requestedOrigin);
        if (candidate.isBlank() && request != null) {
            String referer = request.getHeader("Referer");
            if (StringUtils.hasText(referer)) {
                try {
                    URI u = URI.create(referer);
                    if (u.getScheme() != null && u.getHost() != null) {
                        candidate = u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
                    }
                } catch (Exception ignored) {
                }
            }
        }
        candidate = stripTrailingSlash(candidate);
        if (isLocalOrigin(candidate) || candidate.equals(backendOrigin)) return candidate;
        return backendOrigin;
    }

    private boolean isLocalOrigin(String origin) {
        return origin.matches("^https?://(localhost|127\\.0\\.0\\.1)(:\\d+)?$");
    }

    private String requestBase(HttpServletRequest request) {
        if (request == null) return "";
        String scheme = request.getScheme();
        String host = request.getServerName();
        int port = request.getServerPort();
        StringBuilder sb = new StringBuilder(scheme).append("://").append(host);
        boolean defaultPort = ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
        if (!defaultPort && port > 0) sb.append(":").append(port);
        return sb.toString();
    }

    private String originForState(String state) {
        if (!StringUtils.hasText(state)) return null;
        StateEntry entry = stateStore.get(state);
        return entry == null ? null : entry.origin();
    }

    private void cleanupStates() {
        long now = System.currentTimeMillis();
        stateStore.entrySet().removeIf(e -> e.getValue().expireAt() < now);
    }

    private static String safe(String s) {
        return s == null ? "" : s.trim();
    }

    private static String stripTrailingSlash(String s) {
        String v = safe(s);
        while (v.endsWith("/")) v = v.substring(0, v.length() - 1);
        return v;
    }

    private static String enc(String s) {
        return URLEncoder.encode(s == null ? "" : s, StandardCharsets.UTF_8);
    }

    private static String text(JsonNode node, String field) {
        if (node == null) return "";
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? "" : value.asText("").trim();
    }

    private static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String sha256(String s) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : bytes) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return s.hashCode() + "";
        }
    }
}