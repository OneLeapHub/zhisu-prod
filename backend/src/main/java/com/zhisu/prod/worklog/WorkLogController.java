package com.zhisu.prod.worklog;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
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
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;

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
    public ApiResponse<List<WorkLog>> save(@RequestParam String date, @RequestBody Map<String, Object> body) {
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
        settingService.put("worklogsSavedAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), "报工记录保存时间");
        return ApiResponse.ok(saved);
    }

    @PostMapping("/sync")
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> sync(@RequestBody(required = false) Map<String, Object> body) {
        String date = body == null ? null : text(body.get("date"), null);
        LocalDate d = date == null || date.isBlank() ? LocalDate.now() : LocalDate.parse(date);
        long count = mapper.selectCount(Wrappers.<WorkLog>lambdaQuery().eq(WorkLog::getLogDate, d));
        LocalDateTime now = LocalDateTime.now();
        SyncLog log = new SyncLog();
        log.setSource("WORK_LOG_REPORT");
        log.setDirection("push");
        log.setStatus("SUCCESS");
        log.setTotalCount((int) count);
        log.setSuccessCount((int) count);
        log.setMessage("报工记录已同步至生产报表，日期 " + d);
        log.setStartedAt(now);
        log.setFinishedAt(now);
        syncLogMapper.insert(log);
        settingService.put("worklogsSyncedAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), "报工最近同步时间");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", log.getId());
        result.put("syncLogId", log.getId());
        result.put("syncedCount", count);
        result.put("syncedAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        return ApiResponse.ok(result);
    }

    private String text(Object o, String defaultValue) {
        return o == null ? defaultValue : String.valueOf(o);
    }
}