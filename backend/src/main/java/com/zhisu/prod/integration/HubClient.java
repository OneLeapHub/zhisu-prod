package com.zhisu.prod.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zhisu.prod.system.SettingService;
import lombok.Getter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 集成中心（Hub）客户端：换取并缓存服务令牌、验票、拉取账号画像、回传角色快照。
 * 密钥只从配置 / 环境变量 / 系统设置读取，不在日志或接口中输出。
 */
@Slf4j
@Component
public class HubClient {
    private final ObjectMapper objectMapper;
    private final SettingService settingService;
    private final String baseUrl;
    private final String clientId;
    private final String configuredSecret;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    private String cachedToken;
    private long cachedTokenExpireAt = 0L;

    public HubClient(ObjectMapper objectMapper, SettingService settingService,
                     @Value("${app.hub.base-url:http://8.136.125.31:3100}") String baseUrl,
                     @Value("${app.hub.client-id:injection-statistics-mes}") String clientId,
                     @Value("${app.hub.client-secret:}") String configuredSecret) {
        this.objectMapper = objectMapper;
        this.settingService = settingService;
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.clientId = clientId;
        this.configuredSecret = configuredSecret;
    }

    @Getter
    public static class HubApiException extends RuntimeException {
        private final int status;
        private final String bizCode;

        public HubApiException(int status, String bizCode, String message) {
            super(message);
            this.status = status;
            this.bizCode = bizCode;
        }
    }

    public static class Profile {
        public String identityKey;
        public String displayName;
        public String globalRole;
        public boolean standingDeveloper;
        public boolean standingGrant;
        public String status;
        public String dept;
        public String title;
    }

    public record RedeemResult(String sub, String sys, int appCount) {}

    public record ProfileBatch(List<Profile> accounts, String nextCursor) {}

    private String clientSecret() {
        if (configuredSecret != null && !configuredSecret.isBlank()) return configuredSecret;
        String fromDb = settingService.get("kingdeeClientSecret", "");
        return fromDb == null ? "" : fromDb.trim();
    }

    public synchronized String serviceToken() {
        long now = System.currentTimeMillis();
        if (cachedToken != null && now < cachedTokenExpireAt - 60_000L) return cachedToken;
        String secret = clientSecret();
        if (secret.isBlank()) {
            throw new HubApiException(503, "INTEG-2001", "集成中心客户端凭据未配置");
        }
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("client_id", clientId);
            body.put("client_secret", secret);
            HttpResponse<String> response = send("POST", "/api/v1/integrations/token", body, null);
            if (response.statusCode() != 200) {
                log.warn("集成中心换票失败，HTTP {}", response.statusCode());
                throw new HubApiException(503, "AUTH-1003", "集成中心服务令牌获取失败");
            }
            JsonNode json = objectMapper.readTree(response.body());
            String token = json.path("access_token").asText("");
            long expiresIn = json.path("expires_in").asLong(900);
            if (token.isBlank()) throw new HubApiException(503, "AUTH-1003", "集成中心未返回服务令牌");
            cachedToken = token;
            cachedTokenExpireAt = System.currentTimeMillis() + Math.max(60, expiresIn) * 1000L;
            return token;
        } catch (HubApiException e) {
            throw e;
        } catch (Exception e) {
            log.warn("集成中心换票异常: {}", e.getClass().getSimpleName());
            throw new HubApiException(503, "AUTH-1003", "集成中心服务暂不可用");
        }
    }

    private synchronized void invalidateToken() {
        cachedToken = null;
        cachedTokenExpireAt = 0L;
    }

    public RedeemResult redeemTicket(String ticket) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("ticket", ticket);
            HttpResponse<String> response = send("POST", "/api/v1/tickets/redeem", body, null);
            int status = response.statusCode();
            if (status == 200) {
                JsonNode json = objectMapper.readTree(response.body());
                JsonNode data = json.has("data") && json.get("data").isObject() ? json.get("data") : json;
                String sub = data.path("sub").asText("");
                String sys = data.path("sys").asText("");
                int appCount = data.path("appCount").asInt(data.path("app_count").asInt(0));
                if (sub.isBlank()) throw new HubApiException(400, "AUTH-1001", "票据兑换结果无效");
                return new RedeemResult(sub, sys, appCount);
            }
            String message = safeMessage(response.body());
            if (status == 409) throw new HubApiException(409, "AUTH-1006", "票据已兑换");
            if (status == 410) throw new HubApiException(410, "AUTH-1002", "票据已过期");
            if (status == 400) throw new HubApiException(400, "AUTH-1001", message.isBlank() ? "票据签名无效" : message);
            throw new HubApiException(502, "AUTH-1003", "票据兑换失败");
        } catch (HubApiException e) {
            throw e;
        } catch (Exception e) {
            log.warn("票据兑换调用异常: {}", e.getClass().getSimpleName());
            throw new HubApiException(503, "AUTH-1003", "集成中心服务暂不可用");
        }
    }

    public Profile getProfile(String identityKey) {
        String path = "/api/v1/integrations/" + enc(clientId) + "/accounts/" + enc(identityKey) + "/profile";
        try {
            HttpResponse<String> response = withServiceToken(token -> send("GET", path, null, token));
            int status = response.statusCode();
            if (status == 200) {
                JsonNode json = objectMapper.readTree(response.body());
                return parseProfile(json.has("data") && json.get("data").isObject() ? json.get("data") : json);
            }
            if (status == 403) throw new HubApiException(403, "AUTH-1004", "该账号与本应用无关系");
            if (status == 404) throw new HubApiException(404, "AUTH-1005", "账号不存在或已停用");
            throw new HubApiException(502, "INTEG-2002", "拉取账号画像失败");
        } catch (HubApiException e) {
            throw e;
        } catch (Exception e) {
            log.warn("拉取账号画像异常: {}", e.getClass().getSimpleName());
            throw new HubApiException(503, "INTEG-2002", "集成中心服务暂不可用");
        }
    }

    public ProfileBatch profileBatch(String cursor, int limit) {
        int effectiveLimit = Math.max(1, Math.min(limit <= 0 ? 200 : limit, 500));
        StringBuilder path = new StringBuilder("/api/v1/integrations/").append(enc(clientId))
                .append("/accounts/profile-batch?limit=").append(effectiveLimit);
        if (cursor != null && !cursor.isBlank()) path.append("&cursor=").append(enc(cursor));
        try {
            HttpResponse<String> response = withServiceToken(token -> send("GET", path.toString(), null, token));
            if (response.statusCode() != 200) {
                throw new HubApiException(502, "INTEG-2002", "批量拉取账号画像失败（HTTP " + response.statusCode() + "）");
            }
            JsonNode json = objectMapper.readTree(response.body());
            JsonNode data = json.has("data") && json.get("data").isObject() ? json.get("data") : json;
            List<Profile> accounts = new ArrayList<>();
            for (JsonNode node : data.path("accounts")) accounts.add(parseProfile(node));
            String next = data.path("nextCursor").asText("");
            if (next.isBlank()) next = data.path("next_cursor").asText("");
            return new ProfileBatch(accounts, next.isBlank() ? null : next);
        } catch (HubApiException e) {
            throw e;
        } catch (Exception e) {
            log.warn("批量拉取账号画像异常: {}", e.getClass().getSimpleName());
            throw new HubApiException(503, "INTEG-2002", "集成中心服务暂不可用");
        }
    }

    public int roleReport(List<RoleSnapshotAccount> accounts) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            List<Map<String, Object>> rows = new ArrayList<>();
            for (RoleSnapshotAccount a : accounts) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("identityKey", a.identityKey());
                row.put("roles", a.roles());
                row.put("dept", a.dept() == null ? "" : a.dept());
                rows.add(row);
            }
            body.put("accounts", rows);
            body.put("reportedAt", Instant.now().toString());
            String path = "/api/v1/integrations/" + enc(clientId) + "/role-report";
            HttpResponse<String> response = withServiceToken(token -> send("POST", path, body, token));
            if (response.statusCode() != 200) {
                throw new HubApiException(502, "INTEG-2003", "角色回传失败（HTTP " + response.statusCode() + "）");
            }
            JsonNode json = objectMapper.readTree(response.body());
            JsonNode data = json.has("data") && json.get("data").isObject() ? json.get("data") : json;
            return data.path("accepted").asInt(json.path("accepted").asInt(0));
        } catch (HubApiException e) {
            throw e;
        } catch (Exception e) {
            log.warn("角色回传异常: {}", e.getClass().getSimpleName());
            throw new HubApiException(503, "INTEG-2003", "集成中心服务暂不可用");
        }
    }

    public record RoleSnapshotAccount(String identityKey, List<String> roles, String dept) {}

    private interface CallableWithToken {
        HttpResponse<String> send(String token) throws Exception;
    }

    private HttpResponse<String> withServiceToken(CallableWithToken call) throws Exception {
        String token = serviceToken();
        HttpResponse<String> response = call.send(token);
        if (response.statusCode() == 401) {
            invalidateToken();
            token = serviceToken();
            response = call.send(token);
        }
        return response;
    }

    private HttpResponse<String> send(String method, String path, Object body, String serviceToken) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(baseUrl + path)).timeout(Duration.ofSeconds(10));
        if (serviceToken != null && !serviceToken.isBlank()) builder.header("x-service-token", serviceToken);
        if (body != null) {
            builder.header("Content-Type", "application/json");
            String json = objectMapper.writeValueAsString(body);
            builder.method(method, HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8));
        } else {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        }
        return http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private Profile parseProfile(JsonNode node) {
        Profile p = new Profile();
        p.identityKey = node.path("identityKey").asText(node.path("identity_key").asText(""));
        p.displayName = node.path("displayName").asText("");
        p.globalRole = node.path("globalRole").asText("");
        JsonNode standing = node.path("standing");
        p.standingDeveloper = standing.path("developer").asBoolean(false);
        p.standingGrant = standing.path("grant").asBoolean(false);
        p.status = node.path("status").asText("");
        JsonNode feishu = node.path("feishu");
        p.dept = feishu.path("dept").asText("");
        p.title = feishu.path("title").asText("");
        return p;
    }

    private String safeMessage(String body) {
        try {
            JsonNode node = objectMapper.readTree(body);
            String msg = node.path("message").asText("");
            return msg.length() > 120 ? msg.substring(0, 120) : msg;
        } catch (Exception e) {
            return "";
        }
    }

    private String enc(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}