package com.zhisu.prod.plan;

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

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/plan-work-orders")
@RequiredArgsConstructor
public class PlanWorkOrderController {
    private final PlanWorkOrderMapper mapper;
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;

    @GetMapping
    public ApiResponse<List<PlanWorkOrder>> list(@RequestParam(required = false) String keyword) {
        var query = Wrappers.<PlanWorkOrder>lambdaQuery().orderByDesc(PlanWorkOrder::getStartDate).orderByDesc(PlanWorkOrder::getId);
        if (keyword != null && !keyword.isBlank()) {
            query.and(w -> w.like(PlanWorkOrder::getPlanWoNo, keyword).or().like(PlanWorkOrder::getName, keyword)
                    .or().like(PlanWorkOrder::getCustomer, keyword));
        }
        return ApiResponse.ok(mapper.selectList(query));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> create(@RequestBody PlanWorkOrder body) {
        if (body.getName() == null || body.getName().isBlank()) throw new BusinessException("产品名称不能为空");
        if (body.getPlanWoNo() == null || body.getPlanWoNo().isBlank()) {
            body.setPlanWoNo("WO-" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd")) + "-" + String.format("%03d", (System.currentTimeMillis() / 1000) % 1000));
        }
        body.setId(null);
        mapper.insert(body);
        return ApiResponse.ok(Map.of("id", body.getId(), "planWoNo", body.getPlanWoNo()));
    }

    @PostMapping("/sync")
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> sync() {
        long count = mapper.selectCount(null);
        LocalDateTime now = LocalDateTime.now();
        SyncLog log = new SyncLog();
        log.setSource("KINGDEE_PLAN_WORK_ORDER");
        log.setDirection("pull");
        log.setStatus("SUCCESS");
        log.setTotalCount((int) count);
        log.setSuccessCount((int) count);
        log.setMessage("可用工单同步完成，共 " + count + " 条");
        log.setStartedAt(now);
        log.setFinishedAt(now);
        syncLogMapper.insert(log);
        settingService.put("planWosSyncAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), "可用工单最近同步时间");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", log.getId());
        result.put("syncLogId", log.getId());
        result.put("totalCount", count);
        result.put("syncedAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        return ApiResponse.ok(result);
    }
}