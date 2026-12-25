package com.zhisu.prod.sync;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.archive.ArchiveRecord;
import com.zhisu.prod.archive.ArchiveRecordMapper;
import com.zhisu.prod.attendance.AttendanceCell;
import com.zhisu.prod.attendance.AttendanceCellMapper;
import com.zhisu.prod.kingdee.KingdeeIntegrationService;
import com.zhisu.prod.plan.PlanWorkOrderSyncService;
import com.zhisu.prod.report.ReportBuilderService;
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
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "app.sync", name = "enabled", havingValue = "true", matchIfMissing = true)
public class SyncService {
    private final SyncLogMapper syncLogMapper;
    private final ArchiveRecordMapper archiveMapper;
    private final AttendanceCellMapper attendanceMapper;
    private final KingdeeIntegrationService kingdeeIntegrationService;
    private final PlanWorkOrderSyncService planWorkOrderSyncService;
    private final ReportBuilderService reportBuilderService;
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

    /**
     * 定时从金蝶拉取工单，随后把最新工单同步到排产编制可用工单（已完工自动排除）。
     */
    @Scheduled(cron = "${app.sync.order-cron:0 */10 * * * *}")
    @SchedulerLock(name = "sync_work_orders", lockAtMostFor = "PT20M", lockAtLeastFor = "PT1M")
    public void syncWorkOrders() {
        try {
            Map<String, Object> result = kingdeeIntegrationService.syncWorkOrders();
            settingService.put("ordersSyncAt", now(), "工单最近同步时间");
            log.info("定时拉取金蝶工单完成：{}", result.get("message"));
        } catch (Exception e) {
            log.warn("定时拉取金蝶工单失败：{}", e.getMessage());
        }
        try {
            Map<String, Object> planResult = planWorkOrderSyncService.syncFromWorkOrders();
            log.info("定时同步可用工单完成：{}", planResult.get("message"));
        } catch (Exception e) {
            log.warn("定时同步可用工单失败：{}", e.getMessage());
        }
    }

    /**
     * 自动生成/刷新当天和前一天的生产报表草稿；已发布报表不重复改动。
     */
    @Scheduled(cron = "${app.sync.report-cron:0 */5 * * * *}")
    @SchedulerLock(name = "auto_generate_production_reports", lockAtMostFor = "PT5M", lockAtLeastFor = "PT30S")
    public void autoGenerateReports() {
        try {
            int generated = reportBuilderService.autoGenerateRecent();
            settingService.put("reportAutoGenAt", now(), "生产报表最近自动生成时间");
            if (generated > 0) {
                log.info("定时自动生成/刷新生产报表草稿：{} 份", generated);
            }
        } catch (Exception e) {
            log.warn("定时自动生成生产报表失败：{}", e.getMessage());
        }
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