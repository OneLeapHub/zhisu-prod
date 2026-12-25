package com.zhisu.prod.worklog;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.plan.PlanWorkOrderSyncService;
import com.zhisu.prod.report.ProductionReport;
import com.zhisu.prod.report.ReportBuilderService;
import com.zhisu.prod.system.SettingService;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
@RequestMapping("/api/v1/work-logs")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('STAT','ADMIN')")
public class WorkLogController {
    private final WorkLogMapper mapper;
    private final WorkOrderMapper workOrderMapper;
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;
    private final ReportBuilderService reportBuilderService;
    private final PlanWorkOrderSyncService planWorkOrderSyncService;

    @GetMapping
    public ApiResponse<List<WorkLog>> list(@RequestParam String date) {
        LocalDate d = LocalDate.parse(date);
        List<WorkLog> rows = mapper.selectList(Wrappers.<WorkLog>lambdaQuery()
                .eq(WorkLog::getLogDate, d).orderByAsc(WorkLog::getSortOrder).orderByAsc(WorkLog::getId));
        return ApiResponse.ok(rows);
    }

    @PutMapping
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> save(@RequestParam String date, @RequestBody Map<String, Object> body) {
        LocalDate d = LocalDate.parse(date);
        Object rowsObj = body.get("rows");
        if (!(rowsObj instanceof List<?> list)) throw new BusinessException("rows 必须为数组");
        mapper.delete(Wrappers.<WorkLog>lambdaQuery().eq(WorkLog::getLogDate, d));
        int order = 0;
        List<WorkLog> saved = new ArrayList<>();
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> m)) continue;
            WorkLog row = new WorkLog();
            row.setLogDate(d);
            row.setRowKey(text(m.get("id"), "wl_" + UUID.randomUUID().toString().substring(0, 8)));
            row.setMachine(text(m.get("machine"), ""));
            row.setState(text(m.get("state"), ""));
            row.setOperator(text(m.get("operator"), ""));
            row.setWoNo(text(m.get("woNo"), ""));
            row.setStarted(Boolean.TRUE.equals(m.get("started")) ? 1 : 0);
            row.setStartTime(text(m.get("startTime"), ""));
            row.setSortOrder(order++);
            mapper.insert(row);
            saved.add(row);
        }
        // 读取开工记录中的“已开工”工单号，自动将对应待开工工单流转为生产中
        Set<String> startedWoNos = new LinkedHashSet<>();
        for (WorkLog row : saved) {
            if (Integer.valueOf(1).equals(row.getStarted()) && row.getWoNo() != null && !row.getWoNo().isBlank()) {
                startedWoNos.add(row.getWoNo().trim());
            }
        }
        List<String> startedOrders = new ArrayList<>();
        if (!startedWoNos.isEmpty()) {
            List<WorkOrder> orders = workOrderMapper.selectList(Wrappers.<WorkOrder>lambdaQuery()
                    .in(WorkOrder::getOrderNo, startedWoNos)
                    .eq(WorkOrder::getStatus, "待开工"));
            for (WorkOrder wo : orders) {
                wo.setStatus("生产中");
                if (wo.getStartDate() == null) wo.setStartDate(d);
                workOrderMapper.updateById(wo);
                planWorkOrderSyncService.syncOne(wo);
                startedOrders.add(wo.getOrderNo());
            }
        }
        // 报工记录保存后自动刷新当日生产报表草稿（无已发布计划时自动跳过）
        reportBuilderService.generateDraft(d);
        settingService.put("worklogsSavedAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), "报工记录保存时间");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rows", saved);
        result.put("startedOrders", startedOrders);
        return ApiResponse.ok(result);
    }

    @PostMapping("/sync")
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> sync(@RequestBody(required = false) Map<String, Object> body) {
        String date = body == null ? null : text(body.get("date"), null);
        LocalDate d = date == null || date.isBlank() ? com.zhisu.prod.common.BusinessDate.todayDate() : LocalDate.parse(date);
        long workLogCount = mapper.selectCount(Wrappers.<WorkLog>lambdaQuery().eq(WorkLog::getLogDate, d));
        ProductionReport report = reportBuilderService.generateDraft(d);
        if (report == null) throw new BusinessException("当日暂无已发布生产计划，无法生成生产报表");
        int reportRowCount = 0;
        try {
            reportRowCount = reportBuilderService.countRows(report);
        } catch (Exception ignored) {
            reportRowCount = (int) workLogCount;
        }
        LocalDateTime now = LocalDateTime.now();
        SyncLog log = new SyncLog();
        log.setSource("WORK_LOG_REPORT");
        log.setDirection("push");
        log.setStatus("SUCCESS");
        log.setTotalCount((int) workLogCount);
        log.setSuccessCount(reportRowCount);
        log.setMessage("报工记录已同步至生产报表，日期 " + d + "，生成报表行 " + reportRowCount + " 条");
        log.setStartedAt(now);
        log.setFinishedAt(now);
        syncLogMapper.insert(log);
        settingService.put("worklogsSyncedAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), "报工最近同步时间");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", log.getId());
        result.put("syncLogId", log.getId());
        result.put("syncedCount", reportRowCount);
        result.put("workLogCount", workLogCount);
        result.put("reportId", report.getId());
        result.put("reportVersion", report.getVersion());
        result.put("syncedAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        return ApiResponse.ok(result);
    }

    private String text(Object o, String defaultValue) {
        return o == null ? defaultValue : String.valueOf(o);
    }
}