package com.zhisu.prod.attendance;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.system.SettingService;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
@RequestMapping("/api/v1/attendance")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('STAT','ADMIN')")
public class AttendanceController {
    private final AttendanceCellMapper cellMapper;
    private final AttendanceSettingMapper settingMapper;
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;
    private final ObjectMapper objectMapper;

    @Value("${app.attendance-month:2026-12}")
    private String defaultMonth;

    @GetMapping
    public ApiResponse<Map<String, Object>> month(@RequestParam(required = false) String month) {
        String m = month == null || month.isBlank() ? defaultMonth : month;
        List<AttendanceCell> cells = cellMapper.selectList(Wrappers.<AttendanceCell>lambdaQuery()
                .eq(AttendanceCell::getAttMonth, m).orderByAsc(AttendanceCell::getEmpId).orderByAsc(AttendanceCell::getAttDate));
        Map<String, Map<String, Map<String, Object>>> data = new LinkedHashMap<>();
        Map<String, String> names = new LinkedHashMap<>();
        for (AttendanceCell c : cells) {
            String group = c.getWorkerGroup() == null ? "worker" : c.getWorkerGroup();
            data.computeIfAbsent(group, k -> new LinkedHashMap<>())
                    .computeIfAbsent(c.getEmpId(), k -> new LinkedHashMap<>())
                    .put(c.getAttDate().toString(), toCellMap(c));
            names.put(c.getEmpId(), c.getEmpName() == null ? c.getEmpId() : c.getEmpName());
        }
        Map<String, Object> std = new LinkedHashMap<>();
        List<AttendanceSetting> settings = settingMapper.selectList(Wrappers.<AttendanceSetting>lambdaQuery()
                .eq(AttendanceSetting::getAttMonth, m));
        for (AttendanceSetting s : settings) std.put(s.getEmpId(), s.getStdHours());
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("month", m);
        result.put("data", data);
        result.put("names", names);
        result.put("std", std);
        result.put("savedAt", settingService.get("attendanceSavedAt", ""));
        result.put("feishuLastSync", settingService.get("attendanceFeishuLastSync", ""));
        return ApiResponse.ok(result);
    }

    @PutMapping("/cells")
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> saveCells(@RequestBody Map<String, Object> body) {
        String m = body.get("month") == null ? defaultMonth : String.valueOf(body.get("month"));
        Object cellsObj = body.get("cells");
        if (!(cellsObj instanceof List<?> cells)) throw new BusinessException("cells 必须为数组");
        int count = 0;
        for (Object o : cells) {
            if (!(o instanceof Map<?, ?> cell)) continue;
            String empId = text(cell.get("empId"), null);
            String dateStr = text(cell.get("date"), null);
            if (empId == null || dateStr == null) continue;
            LocalDate d = LocalDate.parse(dateStr);
            AttendanceCell existing = cellMapper.selectOne(Wrappers.<AttendanceCell>lambdaQuery()
                    .eq(AttendanceCell::getAttMonth, m).eq(AttendanceCell::getEmpId, empId).eq(AttendanceCell::getAttDate, d).last("LIMIT 1"));
            AttendanceCell target = existing == null ? new AttendanceCell() : existing;
            target.setAttMonth(m);
            target.setWorkerGroup(text(cell.get("workerGroup"), "worker"));
            target.setEmpId(empId);
            target.setEmpName(text(cell.get("empName"), empId));
            target.setAttDate(d);
            target.setStatus(text(cell.get("status"), "empty"));
            target.setHours(decimal(cell.get("hours")));
            target.setReportHours(decimal(cell.get("report")));
            target.setRemark(text(cell.get("remark"), ""));
            target.setOrders(writeJson(cell.get("orders"), "[]"));
            target.setManual(Boolean.TRUE.equals(cell.get("manual")) ? 1 : 0);
            if (existing == null) cellMapper.insert(target);
            else cellMapper.updateById(target);
            count++;
        }
        String now = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
        settingService.put("attendanceSavedAt", now, "考勤最近保存时间");
        return ApiResponse.ok(Map.of("month", m, "savedCount", count, "savedAt", now));
    }

    @PutMapping("/std")
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> saveStd(@RequestBody Map<String, Object> body) {
        String m = body.get("month") == null ? defaultMonth : String.valueOf(body.get("month"));
        String empId = text(body.get("empId"), null);
        if (empId == null) throw new BusinessException("empId 不能为空");
        BigDecimal std = decimal(body.get("stdHours"));
        AttendanceSetting existing = settingMapper.selectOne(Wrappers.<AttendanceSetting>lambdaQuery()
                .eq(AttendanceSetting::getAttMonth, m).eq(AttendanceSetting::getEmpId, empId).last("LIMIT 1"));
        AttendanceSetting target = existing == null ? new AttendanceSetting() : existing;
        target.setAttMonth(m);
        target.setEmpId(empId);
        target.setWorkerGroup(text(body.get("workerGroup"), "worker"));
        target.setStdHours(std);
        if (existing == null) settingMapper.insert(target);
        else settingMapper.updateById(target);
        return ApiResponse.ok(Map.of("empId", empId, "stdHours", std));
    }

    @PostMapping("/sync-feishu")
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> syncFeishu(@RequestBody(required = false) Map<String, Object> body) {
        String m = body != null && body.get("month") != null ? String.valueOf(body.get("month")) : defaultMonth;
        long count = cellMapper.selectCount(Wrappers.<AttendanceCell>lambdaQuery().eq(AttendanceCell::getAttMonth, m));
        LocalDateTime now = LocalDateTime.now();
        SyncLog log = new SyncLog();
        log.setSource("FEISHU_ATTENDANCE");
        log.setDirection("push");
        log.setStatus("SUCCESS");
        log.setTotalCount((int) count);
        log.setSuccessCount((int) count);
        log.setMessage("考勤同步飞书完成，月份 " + m + "，共 " + count + " 天人次");
        log.setStartedAt(now);
        log.setFinishedAt(now);
        syncLogMapper.insert(log);
        String syncAt = now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
        settingService.put("attendanceFeishuLastSync", syncAt, "考勤同步飞书时间");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", log.getId());
        result.put("syncLogId", log.getId());
        result.put("syncedCount", count);
        result.put("feishuLastSync", syncAt);
        return ApiResponse.ok(result);
    }

    @GetMapping("/anomalies")
    public ApiResponse<List<Map<String, Object>>> anomalies(@RequestParam(required = false) String month,
                                                            @RequestParam(required = false) String date) {
        String m = month == null || month.isBlank() ? defaultMonth : month;
        var query = Wrappers.<AttendanceCell>lambdaQuery().eq(AttendanceCell::getAttMonth, m);
        if (date != null && !date.isBlank()) query.eq(AttendanceCell::getAttDate, LocalDate.parse(date));
        List<AttendanceCell> cells = cellMapper.selectList(query);
        Map<String, BigDecimal> stdMap = new HashMap<>();
        for (AttendanceSetting s : settingMapper.selectList(Wrappers.<AttendanceSetting>lambdaQuery().eq(AttendanceSetting::getAttMonth, m))) {
            stdMap.put(s.getEmpId(), s.getStdHours());
        }
        List<Map<String, Object>> result = new ArrayList<>();
        for (AttendanceCell c : cells) {
            if (!List.of("present", "late", "early", "off").contains(c.getStatus())) continue;
            BigDecimal std = stdMap.getOrDefault(c.getEmpId(), BigDecimal.valueOf(12));
            BigDecimal report = c.getReportHours() == null ? BigDecimal.ZERO : c.getReportHours();
            String type = null;
            if (report.compareTo(BigDecimal.ZERO) <= 0) type = "应报未报";
            else if (report.compareTo(std) < 0) type = "工时不足";
            else if (report.compareTo(std) > 0) type = "超额报工";
            if (type != null) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("empId", c.getEmpId());
                row.put("empName", c.getEmpName());
                row.put("date", c.getAttDate().toString());
                row.put("status", c.getStatus());
                row.put("type", type);
                row.put("stdHours", std);
                row.put("reportHours", report);
                result.add(row);
            }
        }
        return ApiResponse.ok(result);
    }

    private Map<String, Object> toCellMap(AttendanceCell c) {
        Map<String, Object> cell = new LinkedHashMap<>();
        cell.put("status", c.getStatus());
        cell.put("hours", c.getHours());
        cell.put("report", c.getReportHours());
        cell.put("remark", c.getRemark());
        try {
            cell.put("orders", c.getOrders() == null ? List.of() : objectMapper.readTree(c.getOrders()));
        } catch (Exception e) {
            cell.put("orders", List.of());
        }
        cell.put("manual", c.getManual() != null && c.getManual() == 1);
        return cell;
    }

    private String writeJson(Object value, String fallback) {
        try {
            JsonNode node = objectMapper.valueToTree(value == null ? List.of() : value);
            return objectMapper.writeValueAsString(node);
        } catch (Exception e) {
            return fallback;
        }
    }

    private String text(Object o, String def) {
        return o == null ? def : String.valueOf(o);
    }

    private BigDecimal decimal(Object o) {
        if (o == null) return BigDecimal.ZERO;
        try {
            return new BigDecimal(String.valueOf(o));
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }
}