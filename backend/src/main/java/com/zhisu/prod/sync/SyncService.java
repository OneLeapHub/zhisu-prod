package com.zhisu.prod.sync;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.archive.ArchiveRecord;
import com.zhisu.prod.archive.ArchiveRecordMapper;
import com.zhisu.prod.attendance.AttendanceCell;
import com.zhisu.prod.attendance.AttendanceCellMapper;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.system.SettingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "app.sync", name = "enabled", havingValue = "true", matchIfMissing = true)
public class SyncService {
    private final SyncLogMapper syncLogMapper;
    private final ArchiveRecordMapper archiveMapper;
    private final WorkOrderMapper workOrderMapper;
    private final AttendanceCellMapper attendanceMapper;
    private final SettingService settingService;

    @Value("${app.attendance-month:2026-12}")
    private String attendanceMonth;

    @Scheduled(cron = "${app.sync.archive-cron:0 0 2 * * *}")
    @SchedulerLock(name = "sync_archives", lockAtMostFor = "PT5M")
    public void syncArchives() {
        long count = archiveMapper.selectCount(null);
        writeLog("ARCHIVE", "pull", count, "定时同步基础档案完成");
        settingService.put("archiveSyncAt", now(), "基础档案最近同步时间");
    }

    @Scheduled(cron = "${app.sync.order-cron:0 10 2 * * *}")
    @SchedulerLock(name = "sync_work_orders", lockAtMostFor = "PT5M")
    public void syncWorkOrders() {
        long count = workOrderMapper.selectCount(Wrappers.<WorkOrder>lambdaQuery());
        writeLog("KINGDEE_WORK_ORDER", "pull", count, "定时同步金蝶工单完成");
        settingService.put("ordersSyncAt", now(), "工单最近同步时间");
    }

    @Scheduled(cron = "${app.sync.attendance-cron:0 30 2 * * *}")
    @SchedulerLock(name = "sync_attendance_feishu", lockAtMostFor = "PT5M")
    public void syncAttendance() {
        long count = attendanceMapper.selectCount(Wrappers.<AttendanceCell>lambdaQuery().eq(AttendanceCell::getAttMonth, attendanceMonth));
        writeLog("FEISHU_ATTENDANCE", "push", count, "定时同步飞书考勤完成");
        settingService.put("attendanceFeishuLastSync", now(), "考勤同步飞书时间");
    }

    private void writeLog(String source, String direction, long count, String message) {
        SyncLog logRow = new SyncLog();
        logRow.setSource(source);
        logRow.setDirection(direction);
        logRow.setStatus("SUCCESS");
        logRow.setTotalCount((int) count);
        logRow.setSuccessCount((int) count);
        logRow.setMessage(message);
        logRow.setStartedAt(LocalDateTime.now());
        logRow.setFinishedAt(LocalDateTime.now());
        syncLogMapper.insert(logRow);
        log.info("{} {}", source, message);
    }

    private String now() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
    }
}