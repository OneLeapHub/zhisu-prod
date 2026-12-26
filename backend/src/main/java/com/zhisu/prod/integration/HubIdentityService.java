package com.zhisu.prod.integration;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.system.SettingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 集成中心身份 → 本地轻映射与角色回传。
 * 只维护 identity_key ↔ 应用内角色；账号、票据、会话均归集成中心。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class HubIdentityService {
    public static final Set<String> APP_ROLES = Set.of("SUPERVISOR", "STAT", "MANAGER", "ADMIN", "EMPLOYEE", "VIEWER", "SALES");
    private static final String ACTIVE = "active";

    private final HubJwtVerifier jwtVerifier;
    private final HubClient hubClient;
    private final IntegrationIdentityMapper identityMapper;
    private final SettingService settingService;
    private final FeishuEmployeeArchiveService employeeArchiveService;

    @org.springframework.beans.factory.annotation.Value("${app.hub.client-id:injection-statistics-mes}")
    private String hubClientId;

    public static String roleLabel(String role) {
        if (role == null) return "";
        return switch (role) {
            case "SUPERVISOR" -> "车间主管";
            case "STAT" -> "车间统计";
            case "MANAGER" -> "管理员";
            case "ADMIN" -> "系统管理员";
            case "EMPLOYEE" -> "车间员工";
            case "VIEWER" -> "只读观察员";
            case "SALES" -> "销售";
            default -> role;
        };
    }

    /**
     * 身份 → 权限映射规则（自行定义，平台不参与）：
     * 1) standing.developer=true → 应用内最高权限 ADMIN
     * 2) globalRole=platform_admin_super → 应用内管理员 ADMIN
     * 3) globalRole=platform_admin_onlyview → 只读观察员 VIEWER
     * 4) standing.grant=true → 按岗位关键词落到细分角色（主管/统计/经理/管理员/员工），默认车间员工
     * 5) 其余无关系，不分配角色
     */
    public String deriveLocalRole(HubClient.Profile p) {
        if (p == null || !ACTIVE.equalsIgnoreCase(nz(p.status))) return null;
        if (p.standingDeveloper) return "ADMIN";
        if ("platform_admin_super".equals(p.globalRole)) return "ADMIN";
        if ("platform_admin_onlyview".equals(p.globalRole)) return "VIEWER";
        if (p.standingGrant) {
            String title = nz(p.title);
            if (title.contains("主管")) return "SUPERVISOR";
            if (title.contains("统计")) return "STAT";
            if (title.contains("销售")) return "SALES";
            if (title.contains("经理") || title.contains("管理员")) return "MANAGER";
            return "EMPLOYEE";
        }
        return null;
    }

    /**
     * 第 4 条：校验 Hub 票据（JWKS 离线验签）→ redeem → 单拉 profile → 落本地轻映射 → 角色回传。
     */
    public IntegrationIdentity loginByTicket(String ticket) {
        JsonNodeClaims claims;
        try {
            var payload = jwtVerifier.verifyTicket(ticket);
            claims = new JsonNodeClaims(
                    payload.path("sub").asText(""),
                    payload.path("jti").asText(""),
                    payload.path("sys").asText(""));
        } catch (HubJwtVerifier.JwtFailure e) {
            throw new HubClient.HubApiException(e.getStatus(), e.getBizCode(), e.getMessage());
        }
        if (claims.jti().isBlank()) {
            throw new HubClient.HubApiException(400, "AUTH-1001", "票据缺少唯一标识");
        }
        HubClient.RedeemResult redeemed = hubClient.redeemTicket(ticket);
        if (redeemed.sys() != null && !redeemed.sys().isBlank()
                && !hubClientId.equals(redeemed.sys())) {
            throw new HubClient.HubApiException(400, "AUTH-1001", "票据不属于本系统");
        }
        if (claims.sub() != null && !claims.sub().isBlank()
                && !claims.sub().equals(redeemed.sub())) {
            throw new HubClient.HubApiException(400, "AUTH-1001", "票据身份不一致");
        }
        // 核心原则：claim 里的 sub 就是 identity_key，直接作为本地用户主键，不另起用户名/工号主键
        String identityKey = claims.sub();
        HubClient.Profile profile;
        try {
            profile = hubClient.getProfile(identityKey);
        } catch (HubClient.HubApiException e) {
            if (e.getStatus() == 404) freezeIdentity(identityKey);
            throw e;
        }
        if (profile.identityKey != null && !profile.identityKey.isBlank()
                && !identityKey.equals(profile.identityKey)) {
            throw new HubClient.HubApiException(400, "AUTH-1001", "账号画像与票据身份不一致");
        }
        profile.identityKey = identityKey;
        IntegrationIdentity identity = applyProfile(profile, true);
        if (identity == null) {
            throw new HubClient.HubApiException(403, "AUTH-1004", "该账号无应用内角色映射");
        }
        // 触发 1：登录单拉映射后回传角色全量快照
        reportRolesQuietly();
        return identity;
    }

    private record JsonNodeClaims(String sub, String jti, String sys) {}

    public IntegrationIdentity applyProfile(HubClient.Profile p, boolean login) {
        if (p == null || p.identityKey == null || p.identityKey.isBlank()) return null;
        IntegrationIdentity existing = identityMapper.selectById(p.identityKey);
        String localRole = deriveLocalRole(p);
        boolean active = ACTIVE.equalsIgnoreCase(nz(p.status)) && localRole != null;
        if (!active && login) {
            if (existing != null) freezeIdentity(p.identityKey);
            if (!ACTIVE.equalsIgnoreCase(nz(p.status))) {
                throw new HubClient.HubApiException(403, "AUTH-1005", "账号已停用");
            }
            throw new HubClient.HubApiException(403, "AUTH-1004", "该账号无应用内角色映射");
        }
        LocalDateTime now = LocalDateTime.now();
        IntegrationIdentity target = existing != null ? existing : new IntegrationIdentity();
        if (existing == null) target.setIdentityKey(p.identityKey);
        target.setDisplayName(nz(p.displayName));
        target.setDepartment(nz(p.dept));
        target.setTitle(nz(p.title));
        target.setGlobalRole(nz(p.globalRole));
        target.setStandingDeveloper(p.standingDeveloper ? 1 : 0);
        target.setStandingGrant(p.standingGrant ? 1 : 0);
        target.setStatus(nz(p.status));
        target.setLocalRole(active ? localRole : null);
        target.setActive(active ? 1 : 0);
        target.setUpdatedAt(now);
        if (login) target.setLastLoginAt(now);
        if (existing == null) {
            target.setCreatedAt(now);
            identityMapper.insert(target);
        } else {
            identityMapper.updateById(target);
        }
        return active ? target : null;
    }

    public void freezeIdentity(String identityKey) {
        if (identityKey == null || identityKey.isBlank()) return;
        IntegrationIdentity existing = identityMapper.selectById(identityKey);
        if (existing == null) return;
        existing.setActive(0);
        existing.setLocalRole(null);
        existing.setStatus("inactive");
        existing.setUpdatedAt(LocalDateTime.now());
        identityMapper.updateById(existing);
    }

    public IntegrationIdentity findActive(String identityKey) {
        if (identityKey == null || identityKey.isBlank()) return null;
        IntegrationIdentity identity = identityMapper.selectById(identityKey);
        if (identity == null) return null;
        if (!Integer.valueOf(1).equals(identity.getActive())) return null;
        if (!ACTIVE.equalsIgnoreCase(nz(identity.getStatus()))) return null;
        if (identity.getLocalRole() == null || !APP_ROLES.contains(identity.getLocalRole())) return null;
        return identity;
    }

    /**
     * 第 5 条每日 02:00（Hub 24:00 飞书同步之后）：游标分页拉 profile-batch，全量覆盖本地轻映射，随后回传角色。
     */
    @Scheduled(cron = "${app.sync.hub-profile-cron:0 0 2 * * *}", zone = "Asia/Shanghai")
    public void scheduledProfileSync() {
        try {
            Map<String, Object> summary = syncAllProfiles();
            log.info("集成中心每日画像同步完成: {}", summary);
        } catch (Exception e) {
            log.warn("集成中心每日画像同步失败: {}", e.getMessage());
        }
    }

    public Map<String, Object> syncAllProfiles() {
        Map<String, HubClient.Profile> remote = new LinkedHashMap<>();
        String cursor = null;
        Set<String> seenCursors = new LinkedHashSet<>();
        int pageCount = 0;
        do {
            HubClient.ProfileBatch batch = hubClient.profileBatch(cursor, 200);
            for (HubClient.Profile p : batch.accounts()) {
                if (p.identityKey != null && !p.identityKey.isBlank()) remote.put(p.identityKey, p);
            }
            pageCount++;
            cursor = batch.nextCursor();
            if (cursor != null && (!seenCursors.add(cursor) || pageCount > 200)) break;
        } while (cursor != null && !cursor.isBlank());

        LocalDateTime now = LocalDateTime.now();
        for (HubClient.Profile p : remote.values()) {
            IntegrationIdentity existing = identityMapper.selectById(p.identityKey);
            String localRole = deriveLocalRole(p);
            boolean active = ACTIVE.equalsIgnoreCase(nz(p.status)) && localRole != null;
            IntegrationIdentity target = existing != null ? existing : new IntegrationIdentity();
            if (existing == null) target.setIdentityKey(p.identityKey);
            target.setDisplayName(nz(p.displayName));
            target.setDepartment(nz(p.dept));
            target.setTitle(nz(p.title));
            target.setGlobalRole(nz(p.globalRole));
            target.setStandingDeveloper(p.standingDeveloper ? 1 : 0);
            target.setStandingGrant(p.standingGrant ? 1 : 0);
            target.setStatus(nz(p.status));
            target.setLocalRole(active ? localRole : null);
            target.setActive(active ? 1 : 0);
            target.setUpdatedAt(now);
            if (existing == null) {
                target.setCreatedAt(now);
                identityMapper.insert(target);
            } else {
                identityMapper.updateById(target);
            }
        }
        // 全量覆盖：本次清单中不存在的账号（已无关系）移除映射并使其本地会话失效
        List<IntegrationIdentity> all = identityMapper.selectList(null);
        int removed = 0;
        for (IntegrationIdentity row : all) {
            if (!remote.containsKey(row.getIdentityKey())) {
                identityMapper.deleteById(row.getIdentityKey());
                removed++;
            }
        }
        // 触发 2：每日全量映射后回传
        int accepted = reportRoles();
        // 同步把飞书员工数据写入「基础档案 → 人员档案」（同一次拉取的账号清单）
        Map<String, Object> employeeSummary = employeeArchiveService.syncProfiles(remote.values(), now);
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("pageCount", pageCount);
        summary.put("accounts", remote.size());
        summary.put("removed", removed);
        summary.put("accepted", accepted);
        summary.put("feishuEmployees", employeeSummary);
        settingService.put("hubProfileLastSync", now.toString(), "集成中心每日画像同步时间");
        return summary;
    }

    /**
     * 第 6 条：把本地映射出的角色全量回传（全量覆盖、不做增量）。
     */
    public int reportRoles() {
        List<IntegrationIdentity> rows = identityMapper.selectList(
                Wrappers.<IntegrationIdentity>lambdaQuery().orderByAsc(IntegrationIdentity::getIdentityKey));
        List<HubClient.RoleSnapshotAccount> accounts = new ArrayList<>();
        for (IntegrationIdentity row : rows) {
            List<String> roles = new ArrayList<>();
            boolean active = Integer.valueOf(1).equals(row.getActive())
                    && ACTIVE.equalsIgnoreCase(nz(row.getStatus()))
                    && row.getLocalRole() != null;
            if (active) roles.add(roleLabel(row.getLocalRole()));
            accounts.add(new HubClient.RoleSnapshotAccount(row.getIdentityKey(), roles, nz(row.getDepartment())));
        }
        int accepted = hubClient.roleReport(accounts);
        settingService.put("hubRoleReportedAt", LocalDateTime.now().toString(), "集成中心角色快照最近回传时间");
        settingService.put("hubRoleReportAccepted", String.valueOf(accepted), "集成中心角色快照最近回传条数");
        log.info("集成中心角色快照已回传: accounts={}, accepted={}", accounts.size(), accepted);
        return accepted;
    }

    public int reportRolesQuietly() {
        try {
            return reportRoles();
        } catch (Exception e) {
            log.warn("集成中心角色回传失败（不影响主流程）: {}", e.getMessage());
            return -1;
        }
    }

    /**
     * 触发 3：本地角色变更后即时回传。
     */
    public Map<String, Object> updateLocalRole(String identityKey, String role) {
        if (identityKey == null || identityKey.isBlank()) throw new BusinessException("identityKey 不能为空");
        if (role == null || !APP_ROLES.contains(role)) throw new BusinessException("不支持的应用内角色");
        IntegrationIdentity identity = identityMapper.selectById(identityKey);
        if (identity == null) throw new BusinessException(404, "身份映射不存在");
        if (!ACTIVE.equalsIgnoreCase(nz(identity.getStatus()))) {
            throw new BusinessException("该账号已停用，不能分配角色");
        }
        identity.setLocalRole(role);
        identity.setActive(1);
        identity.setUpdatedAt(LocalDateTime.now());
        identityMapper.updateById(identity);
        int accepted = reportRoles();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("identityKey", identityKey);
        result.put("role", role);
        result.put("roleLabel", roleLabel(role));
        result.put("accepted", accepted);
        return result;
    }

    public Map<String, Object> identitySummary() {
        List<IntegrationIdentity> rows = identityMapper.selectList(null);
        int active = 0;
        for (IntegrationIdentity i : rows) {
            if (Integer.valueOf(1).equals(i.getActive())) active++;
        }
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("total", rows.size());
        summary.put("active", active);
        summary.put("lastSyncAt", settingService.get("hubProfileLastSync", ""));
        summary.put("employeeLastSyncAt", settingService.get("feishuEmployeeLastSync", ""));
        summary.put("employeeLastSyncMessage", settingService.get("feishuEmployeeLastSyncMessage", ""));
        summary.put("lastReportedAt", settingService.get("hubRoleReportedAt", ""));
        summary.put("lastReportAccepted", settingService.get("hubRoleReportAccepted", ""));
        return summary;
    }

    public List<Map<String, Object>> listIdentities() {
        List<IntegrationIdentity> rows = identityMapper.selectList(
                Wrappers.<IntegrationIdentity>lambdaQuery().orderByAsc(IntegrationIdentity::getIdentityKey));
        List<Map<String, Object>> result = new ArrayList<>();
        for (IntegrationIdentity i : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("identityKey", i.getIdentityKey());
            m.put("displayName", i.getDisplayName());
            m.put("department", i.getDepartment());
            m.put("title", i.getTitle());
            m.put("globalRole", i.getGlobalRole());
            m.put("role", i.getLocalRole());
            m.put("roleLabel", i.getLocalRole() == null ? "" : roleLabel(i.getLocalRole()));
            m.put("standingDeveloper", Integer.valueOf(1).equals(i.getStandingDeveloper()));
            m.put("standingGrant", Integer.valueOf(1).equals(i.getStandingGrant()));
            m.put("status", i.getStatus());
            m.put("active", Integer.valueOf(1).equals(i.getActive()));
            m.put("lastLoginAt", i.getLastLoginAt() == null ? "" : i.getLastLoginAt().toString());
            m.put("updatedAt", i.getUpdatedAt() == null ? "" : i.getUpdatedAt().toString());
            result.add(m);
        }
        return result;
    }

    public Map<String, Object> identityView(IntegrationIdentity i) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", 0);
        view.put("username", i.getIdentityKey());
        view.put("identityKey", i.getIdentityKey());
        view.put("displayName", i.getDisplayName());
        view.put("role", i.getLocalRole());
        view.put("department", i.getDepartment());
        view.put("title", i.getTitle());
        view.put("avatar", null);
        view.put("authMode", "HUB");
        return view;
    }

    private String nz(String s) {
        return s == null ? "" : s.trim();
    }
}