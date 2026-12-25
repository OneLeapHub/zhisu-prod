package com.zhisu.prod.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.Getter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.EdECPoint;
import java.security.spec.EdECPublicKeySpec;
import java.security.spec.NamedParameterSpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 使用集成中心 JWKS 公钥离线校验 EdDSA(Ed25519) JWT，不依赖网络上的在线 introspect。
 */
@Slf4j
@Component
public class HubJwtVerifier {
    private final ObjectMapper objectMapper;
    private final String baseUrl;
    private final String clientId;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final Map<String, PublicKey> keyCache = new ConcurrentHashMap<>();
    private volatile long jwksFetchedAt = 0L;

    public HubJwtVerifier(ObjectMapper objectMapper,
                          @Value("${app.hub.base-url:http://8.136.125.31:3100}") String baseUrl,
                          @Value("${app.hub.client-id:injection-statistics-mes}") String clientId) {
        this.objectMapper = objectMapper;
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.clientId = clientId;
    }

    @Getter
    public static class JwtFailure extends Exception {
        private final int status;
        private final String bizCode;

        public JwtFailure(int status, String bizCode, String message) {
            super(message);
            this.status = status;
            this.bizCode = bizCode;
        }
    }

    public JsonNode verifyTicket(String ticket) throws JwtFailure {
        JsonNode payload = verifySignature(ticket);
        long now = Instant.now().getEpochSecond();
        long exp = payload.path("exp").asLong(0);
        if (exp <= 0) throw new JwtFailure(400, "AUTH-1001", "票据缺少有效期");
        if (now > exp) throw new JwtFailure(410, "AUTH-1002", "票据已过期");
        if (payload.path("nbf").asLong(0) > now + 5) throw new JwtFailure(400, "AUTH-1001", "票据尚未生效");
        String sys = payload.path("sys").asText("");
        if (!sys.isBlank() && !clientId.equals(sys)) {
            throw new JwtFailure(400, "AUTH-1001", "票据不属于本系统");
        }
        if (payload.path("sub").asText("").isBlank()) {
            throw new JwtFailure(400, "AUTH-1001", "票据缺少身份标识");
        }
        return payload;
    }

    public boolean verifyServiceToken(String token) {
        try {
            JsonNode payload = verifySignature(token);
            long exp = payload.path("exp").asLong(0);
            if (exp <= Instant.now().getEpochSecond()) return false;
            String sub = payload.path("sub").asText("");
            return clientId.equals(sub);
        } catch (Exception e) {
            return false;
        }
    }

    private JsonNode verifySignature(String token) throws JwtFailure {
        if (token == null || token.isBlank()) throw new JwtFailure(400, "AUTH-1001", "票据为空");
        String[] parts = token.split("\\.");
        if (parts.length != 3) throw new JwtFailure(400, "AUTH-1001", "票据格式无效");
        try {
            byte[] headerBytes = Base64.getUrlDecoder().decode(parts[0]);
            JsonNode header = objectMapper.readTree(headerBytes);
            String alg = header.path("alg").asText("");
            if (!"EdDSA".equals(alg)) throw new JwtFailure(400, "AUTH-1001", "票据签名算法无效");
            String kid = header.path("kid").asText("");
            PublicKey key = findKey(kid);
            if (key == null) throw new JwtFailure(400, "AUTH-1001", "票据签名公钥不存在");
            byte[] signingInput = (parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII);
            byte[] signature = Base64.getUrlDecoder().decode(parts[2]);
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(key);
            verifier.update(signingInput);
            if (!verifier.verify(signature)) throw new JwtFailure(400, "AUTH-1001", "票据签名无效");
            return objectMapper.readTree(Base64.getUrlDecoder().decode(parts[1]));
        } catch (JwtFailure e) {
            throw e;
        } catch (Exception e) {
            throw new JwtFailure(400, "AUTH-1001", "票据签名无效");
        }
    }

    private PublicKey findKey(String kid) throws JwtFailure {
        PublicKey key = keyCache.get(kid);
        if (key != null && System.currentTimeMillis() - jwksFetchedAt < 300_000L) return key;
        synchronized (this) {
            key = keyCache.get(kid);
            long now = System.currentTimeMillis();
            if (key != null && now - jwksFetchedAt < 300_000L) return key;
            if (now - jwksFetchedAt > 5_000L) refreshJwks();
            key = keyCache.get(kid);
            if (key == null && !kid.isBlank()) {
                // 可能刚轮换了密钥，强制刷新一次
                refreshJwks();
                key = keyCache.get(kid);
            }
            return key;
        }
    }

    private void refreshJwks() throws JwtFailure {
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/.well-known/jwks.json"))
                    .timeout(Duration.ofSeconds(8)).GET().build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() != 200) throw new JwtFailure(503, "AUTH-1003", "无法获取集成中心公钥");
            JsonNode root = objectMapper.readTree(response.body());
            JsonNode keys = root.path("keys");
            if (!keys.isArray()) throw new JwtFailure(503, "AUTH-1003", "集成中心公钥格式无效");
            Map<String, PublicKey> fresh = new ConcurrentHashMap<>();
            for (JsonNode jwk : keys) {
                String kid = jwk.path("kid").asText("");
                String kty = jwk.path("kty").asText("");
                String crv = jwk.path("crv").asText("");
                String x = jwk.path("x").asText("");
                if (kid.isBlank() || !"OKP".equals(kty) || !"Ed25519".equals(crv) || x.isBlank()) continue;
                fresh.put(kid, decodeEd25519PublicKey(x));
            }
            keyCache.clear();
            keyCache.putAll(fresh);
            jwksFetchedAt = System.currentTimeMillis();
        } catch (JwtFailure e) {
            throw e;
        } catch (Exception e) {
            log.warn("获取集成中心 JWKS 失败: {}", e.getClass().getSimpleName());
            throw new JwtFailure(503, "AUTH-1003", "无法获取集成中心公钥");
        }
    }

    /**
     * JWK OKP x 为 Ed25519 公钥的 32 字节小端编码：低 255 位是 y，最高位是 x 的奇偶标志。
     */
    static PublicKey decodeEd25519PublicKey(String x) throws Exception {
        byte[] raw = Base64.getUrlDecoder().decode(x);
        if (raw.length != 32) throw new IllegalArgumentException("invalid Ed25519 public key length");
        boolean xOdd = (raw[31] & 0x80) != 0;
        byte[] be = new byte[32];
        for (int i = 0; i < 32; i++) be[i] = raw[31 - i];
        be[0] &= (byte) 0x7f;
        BigInteger y = new BigInteger(1, be);
        EdECPoint point = new EdECPoint(xOdd, y);
        return KeyFactory.getInstance("Ed25519")
                .generatePublic(new EdECPublicKeySpec(NamedParameterSpec.ED25519, point));
    }
}