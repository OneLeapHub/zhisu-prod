package com.zhisu.prod.system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.archive.ArchiveRecord;
import com.zhisu.prod.archive.ArchiveRecordMapper;
import com.zhisu.prod.auth.SysUser;
import com.zhisu.prod.auth.SysUserMapper;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessDate;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
public class BootstrapController {
    private final SettingService settingService;
    private final ArchiveRecordMapper archiveRecordMapper;
    private final SysUserMapper sysUserMapper;

    @Value("${app.business-date:2026-12-22}")
    private String businessDate;
    @Value("${app.attendance-month:2026-12}")
    private String attendanceMonth;

    @GetMapping("/bootstrap")
    public ApiResponse<Map<String, Object>> bootstrap() {
        Map<String, Object> result = new LinkedHashMap<>();
        String today = BusinessDate.today();
        if (!today.equals(settingService.get("businessDate", ""))) {
            settingService.put("businessDate", today, "系统业务日期（按北京时间自动同步）");
        }
        result.put("today", today);
        result.put("attendanceMonth", today.substring(0, 7));
        result.put("meta", settingService.all());
        Map<String, Long> archiveCounts = new LinkedHashMap<>();
        for (String seg : new String[]{"person", "packaging", "product", "equipment"}) {
            archiveCounts.put(seg, archiveRecordMapper.selectCount(Wrappers.<ArchiveRecord>lambdaQuery().eq(ArchiveRecord::getSeg, seg)));
        }
        result.put("archiveCounts", archiveCounts);
        result.put("userCount", sysUserMapper.selectCount(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getStatus, 1)));
        return ApiResponse.ok(result);
    }
}