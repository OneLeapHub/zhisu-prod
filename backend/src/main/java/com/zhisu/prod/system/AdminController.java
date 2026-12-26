package com.zhisu.prod.system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.archive.ArchiveRecord;
import com.zhisu.prod.archive.ArchiveRecordMapper;
import com.zhisu.prod.auth.SysUser;
import com.zhisu.prod.auth.SysUserMapper;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.integration.HubIdentityService;
import com.zhisu.prod.integration.IntegrationIdentityMapper;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
@RequestMapping("/api/v1/admin")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
public class AdminController {
    private final SysUserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final SettingService settingService;
    private final AuditLogMapper auditLogMapper;
    private final SyncLogMapper syncLogMapper;
    private final ArchiveRecordMapper archiveRecordMapper;
    private final WorkOrderMapper workOrderMapper;
    private final HubIdentityService hubIdentityService;
    private final IntegrationIdentityMapper integrationIdentityMapper;

    @Value("${app.business-date:2026-12-22}")
    private String defaultBusinessDate;
    @Value("${app.attendance-month:2026-12}")
    private String defaultAttendanceMonth;
    @Value("${app.feishu.app-id:}")
    private String feishuAppId;
    @Value("${app.feishu.app-secret:}")
    private String feishuAppSecret;

    private static final Set<String> ROLES = Set.of("SUPERVISOR", "STAT", "MANAGER", "ADMIN", "EMPLOYEE", "VIEWER", "SALES");
    private static final DateTimeFormatter MINUTE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    @Data
    public static class UserRequest {
        private String username;
        private String displayName;
        private String password;
        private String role;
        private String department;
        private Integer status;
    }

    @Data
    public static class ResetPasswordRequest {
        @NotBlank(message = "新密码不能为空")
        private String password;
    }

    @Data
    public static class SettingsRequest {
        private String businessDate;
        private String attendanceMonth;
    }

    @GetMapping("/overview")
    public ApiResponse<Map<String, Object>> overview() {
        Map<String, Object> result = new LinkedHashMap<>();
        long total = userMapper.selectCount(null);
        long active = userMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getStatus, 1));
        result.put("totalUsers", total);
        result.put("activeUsers", active);
        Map<String, Long> roleCounts = new LinkedHashMap<>();
        for (String role : new String[]{"SUPERVISOR", "STAT", "MANAGER", "ADMIN", "EMPLOYEE", "VIEWER", "SALES"}) {
            roleCounts.put(role, userMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getRole, role)));
        }
        result.put("roleCounts", roleCounts);
        result.put("archiveCount", archiveRecordMapper.selectCount(null));
        result.put("orderCount", workOrderMapper.selectCount(null));
        result.put("pendingOrders", workOrderMapper.selectCount(Wrappers.<WorkOrder>lambdaQuery().eq(WorkOrder::getStatus, "待开工")));
        result.put("inProgressOrders", workOrderMapper.selectCount(Wrappers.<WorkOrder>lambdaQuery().eq(WorkOrder::getStatus, "生产中")));
        result.put("businessDate", com.zhisu.prod.common.BusinessDate.today());
        result.put("attendanceMonth", com.zhisu.prod.common.BusinessDate.today().substring(0, 7));
        Map<String, Object> integrations = new LinkedHashMap<>();
        String feishuId = settingService.get("feishuAppId", feishuAppId);
        String feishuSecret = settingService.get("feishuAppSecret", feishuAppSecret);
        String feishuToken = settingService.get("feishuBitableAppToken", "");
        boolean feishuConfigured = feishuId != null && !feishuId.isBlank()
                && feishuSecret != null && !feishuSecret.isBlank()
                && feishuToken != null && !feishuToken.isBlank();
        integrations.put("feishu", Map.of("configured", feishuConfigured, "label", "飞书多维表格 / 考勤同步"));
        integrations.put("attendance", Map.of("configured", true, "label", "本地考勤数据"));
        integrations.put("syncEngine", Map.of("configured", true, "label", "工单 / 计划同步引擎"));
        result.put("integrations", integrations);
        return ApiResponse.ok(result);
    }

    @GetMapping("/users")
    public ApiResponse<List<Map<String, Object>>> users() {
        List<SysUser> list = userMapper.selectList(Wrappers.<SysUser>lambdaQuery().orderByAsc(SysUser::getId));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (SysUser u : list) rows.add(userView(u));
        return ApiResponse.ok(rows);
    }

    @PostMapping("/users")
    public ApiResponse<Map<String, Object>> createUser(@RequestBody UserRequest req) {
        String username = trim(req.getUsername());
        String displayName = trim(req.getDisplayName());
        String role = trim(req.getRole());
        String password = req.getPassword() == null ? "" : req.getPassword();
        if (username.isEmpty()) throw new BusinessException("用户名不能为空");
        if (!username.matches("^[a-zA-Z0-9_.-]{2,32}$")) throw new BusinessException("用户名需为 2-32 位字母、数字、下划线、点或短横线");
        if (displayName.isEmpty()) throw new BusinessException("姓名不能为空");
        if (!ROLES.contains(role)) throw new BusinessException("请选择正确的角色");
        if (password.length() < 6) throw new BusinessException("密码长度不能少于 6 位");
        if (userMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, username)) > 0) {
            throw new BusinessException("用户名已存在");
        }
        // identity_key 是集成中心身份的唯一主键，禁止在本地账号表另起同名主键
        if (integrationIdentityMapper.selectById(username) != null) {
            throw new BusinessException("该标识是集成中心身份主键，不能另建本地账号");
        }
        SysUser user = new SysUser();
        user.setUsername(username);
        user.setDisplayName(displayName);
        user.setPassword(passwordEncoder.encode(password));
        user.setRole(role);
        user.setDepartment(trim(req.getDepartment()));
        user.setStatus(req.getStatus() != null && req.getStatus() == 0 ? 0 : 1);
        userMapper.insert(user);
        audit("新增用户", "用户", String.valueOf(user.getId()), "创建账号 " + username + "（" + roleLabel(role) + "）");
        return ApiResponse.ok(userView(userMapper.selectById(user.getId())));
    }

    @PutMapping("/users/{id}")
    public ApiResponse<Map<String, Object>> updateUser(@PathVariable Long id, @RequestBody UserRequest req) {
        SysUser target = requireUser(id);
        String displayName = trim(req.getDisplayName());
        String role = trim(req.getRole());
        if (displayName.isEmpty()) throw new BusinessException("姓名不能为空");
        if (!ROLES.contains(role)) throw new BusinessException("请选择正确的角色");
        int newStatus = req.getStatus() != null && req.getStatus() == 0 ? 0 : 1;
        boolean self = Objects.equals(target.getUsername(), currentUsername());
        if (self && (newStatus != 1 || !"ADMIN".equals(role))) {
            throw new BusinessException("不能停用或降级当前登录的管理员账号");
        }
        if ("ADMIN".equals(target.getRole()) && Integer.valueOf(1).equals(target.getStatus())
                && (!"ADMIN".equals(role) || newStatus != 1)) {
            ensureNotLastAdmin(target);
        }
        target.setDisplayName(displayName);
        target.setRole(role);
        target.setDepartment(trim(req.getDepartment()));
        target.setStatus(newStatus);
        target.setUpdatedAt(LocalDateTime.now());
        userMapper.updateById(target);
        audit("编辑用户", "用户", String.valueOf(id), "修改账号 " + target.getUsername() + " 为 " + roleLabel(role) + (newStatus == 0 ? "（停用）" : ""));
        // 触发 3：本地角色/状态变更后即时回传角色全量快照
        hubIdentityService.reportRolesQuietly();
        return ApiResponse.ok(userView(userMapper.selectById(id)));
    }

    @PostMapping("/users/{id}/reset-password")
    public ApiResponse<Void> resetPassword(@PathVariable Long id, @Valid @RequestBody ResetPasswordRequest req) {
        if (req.getPassword() == null || req.getPassword().length() < 6) {
            throw new BusinessException("密码长度不能少于 6 位");
        }
        SysUser target = requireUser(id);
        target.setPassword(passwordEncoder.encode(req.getPassword()));
        target.setUpdatedAt(LocalDateTime.now());
        userMapper.updateById(target);
        audit("重置密码", "用户", String.valueOf(id), "重置账号 " + target.getUsername() + " 的登录密码");
        return ApiResponse.ok();
    }

    @PatchMapping("/users/{id}/status")
    public ApiResponse<Map<String, Object>> updateStatus(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        SysUser target = requireUser(id);
        int status = body.get("status") != null && Integer.parseInt(String.valueOf(body.get("status"))) == 0 ? 0 : 1;
        if (Objects.equals(target.getUsername(), currentUsername()) && status == 0) {
            throw new BusinessException("不能停用当前登录的管理员账号");
        }
        if (status == 0 && "ADMIN".equals(target.getRole()) && Integer.valueOf(1).equals(target.getStatus())) {
            ensureNotLastAdmin(target);
        }
        target.setStatus(status);
        target.setUpdatedAt(LocalDateTime.now());
        userMapper.updateById(target);
        audit(status == 1 ? "启用账号" : "停用账号", "用户", String.valueOf(id), target.getUsername() + " " + (status == 1 ? "已启用" : "已停用"));
        hubIdentityService.reportRolesQuietly();
        return ApiResponse.ok(userView(userMapper.selectById(id)));
    }

    @DeleteMapping("/users/{id}")
    public ApiResponse<Void> deleteUser(@PathVariable Long id) {
        SysUser target = requireUser(id);
        if (Objects.equals(target.getUsername(), currentUsername())) {
            throw new BusinessException("不能删除当前登录的管理员账号");
        }
        if ("ADMIN".equals(target.getRole()) && Integer.valueOf(1).equals(target.getStatus())) {
            ensureNotLastAdmin(target);
        }
        userMapper.deleteById(id);
        audit("删除用户", "用户", String.valueOf(id), "删除账号 " + target.getUsername());
        hubIdentityService.reportRolesQuietly();
        return ApiResponse.ok();
    }

    @GetMapping("/settings")
    public ApiResponse<Map<String, Object>> settings() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("businessDate", com.zhisu.prod.common.BusinessDate.today());
        result.put("attendanceMonth", com.zhisu.prod.common.BusinessDate.today().substring(0, 7));
        return ApiResponse.ok(result);
    }

    @PutMapping("/settings")
    public ApiResponse<Map<String, Object>> saveSettings(@RequestBody SettingsRequest req) {
        String businessDate = trim(req.getBusinessDate());
        String attendanceMonth = trim(req.getAttendanceMonth());
        if (businessDate.isEmpty()) throw new BusinessException("业务日期不能为空");
        try {
            LocalDate.parse(businessDate);
        } catch (Exception e) {
            throw new BusinessException("业务日期格式应为 yyyy-MM-dd");
        }
        if (attendanceMonth.isEmpty()) throw new BusinessException("考勤月份不能为空");
        try {
            YearMonth.parse(attendanceMonth);
        } catch (Exception e) {
            throw new BusinessException("考勤月份格式应为 yyyy-MM");
        }
        String oldDate = settingService.get("businessDate", defaultBusinessDate);
        String oldMonth = settingService.get("attendanceMonth", defaultAttendanceMonth);
        settingService.put("businessDate", businessDate, "系统业务日期");
        settingService.put("attendanceMonth", attendanceMonth, "系统考勤月份");
        audit("修改系统参数", "系统设置", "settings", "业务日期 " + oldDate + " → " + businessDate + "；考勤月份 " + oldMonth + " → " + attendanceMonth);
        return settings();
    }

    @GetMapping("/audit-logs")
    public ApiResponse<List<Map<String, Object>>> auditLogs() {
        List<AuditLog> list = auditLogMapper.selectList(Wrappers.<AuditLog>lambdaQuery()
                .orderByDesc(AuditLog::getId).last("LIMIT 100"));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (AuditLog log : list) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", log.getId());
            row.put("username", log.getUsername());
            row.put("action", log.getAction());
            row.put("resource", log.getResource());
            row.put("resourceId", log.getResourceId());
            row.put("detail", log.getDetail());
            row.put("createdAt", log.getCreatedAt() == null ? "" : log.getCreatedAt().format(MINUTE_FMT));
            rows.add(row);
        }
        return ApiResponse.ok(rows);
    }

    @GetMapping("/sync-logs")
    public ApiResponse<List<SyncLog>> syncLogs() {
        List<SyncLog> list = syncLogMapper.selectList(Wrappers.<SyncLog>lambdaQuery()
                .orderByDesc(SyncLog::getStartedAt).last("LIMIT 30"));
        return ApiResponse.ok(list);
    }

    private SysUser requireUser(Long id) {
        SysUser user = userMapper.selectById(id);
        if (user == null) throw new BusinessException("用户不存在");
        return user;
    }

    private void ensureNotLastAdmin(SysUser target) {
        long others = userMapper.selectCount(Wrappers.<SysUser>lambdaQuery()
                .eq(SysUser::getRole, "ADMIN").eq(SysUser::getStatus, 1).ne(SysUser::getId, target.getId()));
        if (others == 0) throw new BusinessException("系统至少保留一个启用状态的系统管理员");
    }

    private String currentUsername() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return auth == null ? "" : String.valueOf(auth.getName());
    }

    private Map<String, Object> userView(SysUser u) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", u.getId());
        m.put("username", u.getUsername());
        m.put("displayName", u.getDisplayName());
        m.put("role", u.getRole());
        m.put("department", u.getDepartment() == null ? "" : u.getDepartment());
        m.put("status", u.getStatus());
        m.put("createdAt", u.getCreatedAt() == null ? "" : u.getCreatedAt().format(MINUTE_FMT));
        m.put("updatedAt", u.getUpdatedAt() == null ? "" : u.getUpdatedAt().format(MINUTE_FMT));
        return m;
    }

    private void audit(String action, String resource, String resourceId, String detail) {
        try {
            AuditLog log = new AuditLog();
            String username = currentUsername();
            log.setUsername(username);
            SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, username));
            if (user != null) log.setUserId(user.getId());
            log.setAction(action);
            log.setResource(resource);
            log.setResourceId(resourceId);
            log.setDetail(detail);
            log.setCreatedAt(LocalDateTime.now());
            auditLogMapper.insert(log);
        } catch (Exception ignored) {
            // 日志记录失败不影响主流程
        }
    }

    private String roleLabel(String role) {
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

    private String trim(String value) {
        return value == null ? "" : value.trim();
    }
}