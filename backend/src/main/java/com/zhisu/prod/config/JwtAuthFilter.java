package com.zhisu.prod.config;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.auth.SysUser;
import com.zhisu.prod.auth.SysUserMapper;
import com.zhisu.prod.integration.HubIdentityService;
import com.zhisu.prod.integration.IntegrationIdentity;
import io.jsonwebtoken.Claims;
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

@Component
@RequiredArgsConstructor
public class JwtAuthFilter extends OncePerRequestFilter {
    private final JwtService jwtService;
    private final SysUserMapper userMapper;
    private final HubIdentityService hubIdentityService;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            try {
                Claims claims = jwtService.parse(header.substring(7));
                String subject = claims.getSubject();
                // 集成中心身份优先：subject 即 identity_key（本地用户主键），每日全量/停用后 active=0 会在此被冻结
                IntegrationIdentity identity = hubIdentityService.findActive(subject);
                if (identity != null) {
                    var auth = new UsernamePasswordAuthenticationToken(
                            identity.getIdentityKey(), null,
                            List.of(new SimpleGrantedAuthority("ROLE_" + identity.getLocalRole())));
                    SecurityContextHolder.getContext().setAuthentication(auth);
                    request.setAttribute("displayName", identity.getDisplayName());
                } else {
                    SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery()
                            .eq(SysUser::getUsername, subject).eq(SysUser::getStatus, 1));
                    if (user != null) {
                        var auth = new UsernamePasswordAuthenticationToken(
                                user.getUsername(), null,
                                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole())));
                        SecurityContextHolder.getContext().setAuthentication(auth);
                        request.setAttribute("displayName", user.getDisplayName());
                    }
                }
            } catch (Exception ignored) {
                SecurityContextHolder.clearContext();
            }
        }
        chain.doFilter(request, response);
    }
}