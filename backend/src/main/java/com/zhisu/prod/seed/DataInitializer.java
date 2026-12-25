package com.zhisu.prod.seed;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zhisu.prod.archive.ArchiveRecord;
import com.zhisu.prod.archive.ArchiveRecordMapper;
import com.zhisu.prod.attendance.AttendanceCell;
import com.zhisu.prod.attendance.AttendanceCellMapper;
import com.zhisu.prod.attendance.AttendanceSetting;
import com.zhisu.prod.attendance.AttendanceSettingMapper;
import com.zhisu.prod.auth.SysUser;
import com.zhisu.prod.auth.SysUserMapper;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.plan.*;
import com.zhisu.prod.report.ProductionReport;
import com.zhisu.prod.report.ProductionReportMapper;
import com.zhisu.prod.system.SettingService;
import com.zhisu.prod.worklog.WorkLog;
import com.zhisu.prod.worklog.WorkLogMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.io.InputStream;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Slf4j
@Component
@RequiredArgsConstructor
public class DataInitializer implements ApplicationRunner {
    private final SysUserMapper userMapper;
    private final ArchiveRecordMapper archiveMapper;
    private final WorkOrderMapper workOrderMapper;
    private final PlanWorkOrderMapper planWorkOrderMapper;
    private final ProductionPlanMapper planMapper;
    private final PlanItemMapper planItemMapper;
    private final ProductionReportMapper reportMapper;
    private final AttendanceCellMapper attendanceCellMapper;
    private final AttendanceSettingMapper attendanceSettingMapper;
    private final WorkLogMapper workLogMapper;
    private final SettingService settingService;
    private final PasswordEncoder passwordEncoder;
    private final ObjectMapper objectMapper;

    private static final DateTimeFormatter MINUTE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (userMapper.selectCount(null) > 0) {
            ensureEmployeeUser();
            log.info("Seed skipped: database already initialized");
            return;
        }
        try (InputStream is = new ClassPathResource("seed-data.json").getInputStream()) {
            JsonNode root = objectMapper.readTree(is);
            seedUsers();
            Map<String, String> personNames = seedArchives(root.path("archives"));
            seedPlanWorkOrders(root.path("planWos"));
            seedOrders(root.path("orders"));
            seedPlans(root.path("plans"));
            seedReports(root);
            seedAttendance(root.path("attendance"), personNames);
            seedWorkLogs(root.path("worklogs").path("byDate"));
            seedMeta(root.path("meta"));
            log.info("Seed data initialized successfully");
        } catch (Exception e) {
            throw new IllegalStateException("初始化种子数据失败: " + e.getMessage(), e);
        }
    }

    private void seedUsers() {
        addUser("zhangwei", "张伟", "SUPERVISOR", "生产部");
        addUser("liumeiling", "刘美玲", "STAT", "生产部");
        addUser("admin", "系统管理员", "ADMIN", "信息部");
        ensureManagerUser();
        ensureEmployeeUser();
    }

    private void ensureManagerUser() {
        if (userMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, "manager")) > 0) return;
        addUser("manager", "管理员", "MANAGER", "生产部");
        log.info("Manager demo account created: manager / 123456");
    }

    private void ensureEmployeeUser() {
        if (userMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, "chenqi")) > 0) return;
        addUser("chenqi", "陈启", "EMPLOYEE", "注塑车间");
        log.info("Employee demo account created: chenqi / 123456");
    }

    private void addUser(String username, String displayName, String role, String department) {
        SysUser u = new SysUser();
        u.setUsername(username);
        u.setPassword(passwordEncoder.encode("123456"));
        u.setDisplayName(displayName);
        u.setRole(role);
        u.setDepartment(department);
        u.setStatus(1);
        userMapper.insert(u);
    }

    private Map<String, String> seedArchives(JsonNode archives) throws Exception {
        Map<String, String> personNames = new HashMap<>();
        Iterator<Map.Entry<String, JsonNode>> segIt = archives.fields();
        while (segIt.hasNext()) {
            Map.Entry<String, JsonNode> segEntry = segIt.next();
            String seg = segEntry.getKey();
            for (JsonNode item : segEntry.getValue()) {
                String bizId = item.path("id").asText(item.path("code").asText("ARC-" + System.nanoTime()));
                String name = item.path("name").asText(item.path("product").asText(bizId));
                ArchiveRecord r = new ArchiveRecord();
                r.setSeg(seg);
                r.setBizId(bizId);
                r.setName(name);
                r.setCategory(item.path("category").asText(item.path("type").asText(item.path("position").asText(""))));
                r.setStatus(item.path("status").asText(""));
                r.setPayload(objectMapper.writeValueAsString(item));
                archiveMapper.insert(r);
                if ("person".equals(seg)) personNames.put(bizId, name);
            }
        }
        return personNames;
    }

    private void seedPlanWorkOrders(JsonNode arr) {
        for (JsonNode n : arr) {
            PlanWorkOrder p = new PlanWorkOrder();
            p.setPlanWoNo(n.path("id").asText());
            p.setName(n.path("name").asText());
            p.setMaterial(n.path("material").asText());
            p.setFinished(n.path("finished").asText());
            p.setSpec(n.path("spec").asText());
            p.setQty(dec(n, "qty"));
            p.setStartDate(date(n, "startDate"));
            p.setReleaseDate(date(n, "releaseDate"));
            p.setSales(n.path("sales").asText());
            p.setCustomer(n.path("customer").asText());
            p.setMold(n.path("mold").asText());
            p.setProcess(n.path("process").asText());
            p.setRemark(n.path("remark").asText());
            p.setCavities(n.path("cavities").asInt(1));
            p.setPlanRemark(n.path("planRemark").asText(""));
            planWorkOrderMapper.insert(p);
        }
    }

    private void seedOrders(JsonNode arr) {
        for (JsonNode n : arr) {
            WorkOrder wo = new WorkOrder();
            wo.setOrderNo(n.path("id").asText());
            wo.setCustomer(n.path("customer").asText());
            wo.setMold(n.path("mold").asText());
            wo.setMaterial(n.path("material").asText());
            wo.setName(n.path("name").asText());
            wo.setModel(n.path("model").asText());
            wo.setOrderDate(date(n, "orderDate"));
            wo.setReqQty(dec(n, "reqQty"));
            wo.setStartDate(date(n, "startDate"));
            wo.setFinishDate(date(n, "finishDate"));
            wo.setDoneQty(dec(n, "doneQty"));
            wo.setStatus(n.path("status").asText("待开工"));
            wo.setSales(n.path("sales").asText());
            wo.setProcess(n.path("process").asText());
            workOrderMapper.insert(wo);
        }
    }

    private void seedPlans(JsonNode arr) {
        for (JsonNode n : arr) {
            ProductionPlan plan = new ProductionPlan();
            plan.setPlanNo(n.path("id").asText());
            plan.setPlanDate(date(n, "date"));
            plan.setPublishedAt(dateTime(n, "publishedAt"));
            plan.setStatus(n.path("status").asText("已发布"));
            plan.setCreatedBy("张伟");
            planMapper.insert(plan);
            int order = 0;
            for (JsonNode it : n.path("items")) {
                PlanItem item = new PlanItem();
                item.setPlanId(plan.getId());
                item.setRowId(it.path("rowId").asText("pi_" + UUID.randomUUID().toString().substring(0, 8)));
                item.setWoId(it.path("woId").asText(it.path("woNo").asText()));
                item.setWoNo(it.path("woNo").asText(it.path("woId").asText()));
                item.setMachine(it.path("machine").asText());
                item.setMachineState(it.path("machineState").asText());
                item.setName(it.path("name").asText());
                item.setMaterial(it.path("material").asText());
                item.setFinishedState(it.path("finishedState").asText());
                item.setSpec(it.path("spec").asText());
                item.setQty(dec(it, "qty"));
                item.setReqQty(dec(it, "reqQty").compareTo(BigDecimal.ZERO) == 0 ? dec(it, "qty") : dec(it, "reqQty"));
                item.setPlanDate(date(it, "planDate") == null ? plan.getPlanDate() : date(it, "planDate"));
                item.setStartDate(date(it, "startDate"));
                item.setReleaseDate(date(it, "releaseDate"));
                item.setSales(it.path("sales").asText());
                item.setCustomer(it.path("customer").asText());
                item.setMold(it.path("mold").asText());
                item.setProcess(it.path("process").asText());
                item.setRemark(it.path("remark").asText());
                item.setPlanStatus(it.path("planStatus").asText(plan.getStatus()));
                item.setSortOrder(order++);
                planItemMapper.insert(item);
            }
        }
    }

    private void seedReports(JsonNode root) throws Exception {
        String rowsJson = objectMapper.writeValueAsString(root.path("reportRows"));
        String today = root.path("today").asText("2026-12-22");
        for (JsonNode h : root.path("reportHistory")) {
            String d = h.path("date").asText();
            ProductionReport report = new ProductionReport();
            report.setReportDate(LocalDate.parse(d));
            report.setVersion(1);
            report.setStatus(d.equals(today) ? "已发布" : "已归档");
            report.setReportRows(rowsJson);
            if (d.equals(today)) {
                report.setPublishedAt(LocalDateTime.now());
                report.setPublishedBy("刘美玲");
            }
            reportMapper.insert(report);
        }
        if (root.path("reportHistory").isEmpty()) {
            ProductionReport report = new ProductionReport();
            report.setReportDate(LocalDate.parse(today));
            report.setVersion(1);
            report.setStatus("已发布");
            report.setReportRows(rowsJson);
            report.setPublishedAt(LocalDateTime.now());
            report.setPublishedBy("刘美玲");
            reportMapper.insert(report);
        }
        JsonNode meta = root.path("reportMeta");
        if (meta.has("updatedAt")) settingService.put("reportUpdatedAt", meta.path("updatedAt").asText(), "报表最近更新时间");
        if (meta.has("publishedAt")) settingService.put("reportPublishedAt", meta.path("publishedAt").asText(), "报表最近发布时间");
    }

    private void seedAttendance(JsonNode att, Map<String, String> personNames) throws Exception {
        String month = att.path("data").isObject() ? inferMonth(att.path("data")) : "2026-12";
        Map<String, String> empGroup = new HashMap<>();
        Iterator<Map.Entry<String, JsonNode>> groupIt = att.path("data").fields();
        int cellCount = 0;
        while (groupIt.hasNext()) {
            Map.Entry<String, JsonNode> groupEntry = groupIt.next();
            String group = groupEntry.getKey();
            Iterator<Map.Entry<String, JsonNode>> empIt = groupEntry.getValue().fields();
            while (empIt.hasNext()) {
                Map.Entry<String, JsonNode> empEntry = empIt.next();
                String empId = empEntry.getKey();
                empGroup.put(empId, group);
                Iterator<Map.Entry<String, JsonNode>> dateIt = empEntry.getValue().fields();
                while (dateIt.hasNext()) {
                    Map.Entry<String, JsonNode> dateEntry = dateIt.next();
                    JsonNode c = dateEntry.getValue();
                    AttendanceCell cell = new AttendanceCell();
                    cell.setAttMonth(dateEntry.getKey().length() >= 7 ? dateEntry.getKey().substring(0, 7) : month);
                    cell.setWorkerGroup(group);
                    cell.setEmpId(empId);
                    cell.setEmpName(personNames.getOrDefault(empId, empId));
                    cell.setAttDate(LocalDate.parse(dateEntry.getKey()));
                    cell.setStatus(c.path("status").asText("empty"));
                    cell.setHours(dec(c, "hours"));
                    cell.setReportHours(dec(c, "report"));
                    cell.setRemark(c.path("remark").asText(""));
                    cell.setOrders(objectMapper.writeValueAsString(c.path("orders")));
                    cell.setManual(c.path("manual").asBoolean(false) ? 1 : 0);
                    attendanceCellMapper.insert(cell);
                    cellCount++;
                }
            }
        }
        Iterator<Map.Entry<String, JsonNode>> stdIt = att.path("std").fields();
        while (stdIt.hasNext()) {
            Map.Entry<String, JsonNode> e = stdIt.next();
            AttendanceSetting setting = new AttendanceSetting();
            setting.setAttMonth(month);
            setting.setEmpId(e.getKey());
            setting.setWorkerGroup(empGroup.getOrDefault(e.getKey(), "worker"));
            setting.setStdHours(new BigDecimal(e.getValue().asText("12")));
            attendanceSettingMapper.insert(setting);
        }
        if (att.hasNonNull("savedAt")) settingService.put("attendanceSavedAt", att.path("savedAt").asText(), "考勤最近保存时间");
        if (att.hasNonNull("feishuLastSync")) settingService.put("attendanceFeishuLastSync", att.path("feishuLastSync").asText(), "考勤同步飞书时间");
        log.info("Seeded attendance cells: {}", cellCount);
    }

    private String inferMonth(JsonNode data) {
        Iterator<Map.Entry<String, JsonNode>> git = data.fields();
        while (git.hasNext()) {
            Map.Entry<String, JsonNode> g = git.next();
            Iterator<Map.Entry<String, JsonNode>> eit = g.getValue().fields();
            while (eit.hasNext()) {
                Map.Entry<String, JsonNode> e = eit.next();
                Iterator<String> dates = e.getValue().fieldNames();
                if (dates.hasNext()) {
                    String d = dates.next();
                    if (d.length() >= 7) return d.substring(0, 7);
                }
            }
        }
        return "2026-12";
    }

    private void seedWorkLogs(JsonNode byDate) {
        Iterator<Map.Entry<String, JsonNode>> it = byDate.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> entry = it.next();
            LocalDate d = LocalDate.parse(entry.getKey());
            int order = 0;
            for (JsonNode n : entry.getValue()) {
                WorkLog w = new WorkLog();
                w.setLogDate(d);
                w.setRowKey(n.path("id").asText("wl_" + order));
                w.setMachine(n.path("machine").asText());
                w.setState(n.path("state").asText());
                w.setOperator(n.path("operator").asText(""));
                w.setWoNo(n.path("woNo").asText(""));
                w.setStarted(n.path("started").asBoolean(false) ? 1 : 0);
                w.setStartTime(n.path("startTime").asText(""));
                w.setSortOrder(order++);
                workLogMapper.insert(w);
            }
        }
        if (byDate.isObject()) {
            Iterator<String> dates = byDate.fieldNames();
            if (dates.hasNext()) {
                // savedAt/syncedAt stored at worklogs level are handled below by caller-independent defaults
            }
        }
    }

    private void seedMeta(JsonNode meta) {
        if (meta == null || !meta.isObject()) return;
        Iterator<Map.Entry<String, JsonNode>> it = meta.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> e = it.next();
            settingService.put(e.getKey(), e.getValue().asText(""), "种子元数据");
        }
        settingService.put("worklogsSavedAt", "2026-12-22 17:30", "报工记录保存时间");
        settingService.put("archiveSyncAt", "2026-12-22 08:00", "基础档案最近同步时间");
    }

    private BigDecimal dec(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull() || v.asText().isBlank()) return BigDecimal.ZERO;
        try {
            return new BigDecimal(v.asText());
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }

    private LocalDate date(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull()) return null;
        String s = v.asText().trim();
        if (s.length() < 10 || !s.contains("-")) return null;
        try {
            return LocalDate.parse(s.substring(0, 10));
        } catch (Exception e) {
            return null;
        }
    }

    private LocalDateTime dateTime(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull()) return null;
        String s = v.asText().trim();
        try {
            if (s.length() >= 16) return LocalDateTime.parse(s.substring(0, 16), MINUTE_FMT);
            if (s.length() >= 10) return LocalDate.parse(s.substring(0, 10)).atStartOfDay();
        } catch (Exception ignored) {
        }
        return null;
    }
}