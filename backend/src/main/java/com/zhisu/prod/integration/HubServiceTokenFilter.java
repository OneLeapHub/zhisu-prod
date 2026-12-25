package com.zhisu.prod.integration;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/**
 * 对 /integrations/injection-statistics-mes/** 校验 x-service-token。
 * 仅接受 Hub 签发的、sub=injection-statistics-mes 且未过期的服务令牌（JWKS 离线验签）。
 */
@Component
@RequiredArgsConstructor
public class HubServiceTokenFilter extends OncePerRequestFilter {
    private final HubJwtVerifier jwtVerifier;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path == null || !path.startsWith("/integrations/injection-statistics-mes/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String token = request.getHeader("x-service-token");
        if (token != null && !token.isBlank() && jwtVerifier.verifyServiceToken(token)) {
            var auth = new UsernamePasswordAuthenticationToken(
                    "injection-statistics-mes", null,
                    List.of(new SimpleGrantedAuthority("ROLE_INTEGRATION")));
            SecurityContextHolder.getContext().setAuthentication(auth);
        }
        chain.doFilter(request, response);
    }
}