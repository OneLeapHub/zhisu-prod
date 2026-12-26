package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/plan-work-orders")
@RequiredArgsConstructor
public class PlanWorkOrderController {
    private final PlanWorkOrderMapper mapper;
    private final PlanWorkOrderSyncService syncService;

    @GetMapping
    public ApiResponse<List<PlanWorkOrder>> list(@RequestParam(required = false) String keyword) {
        var query = Wrappers.<PlanWorkOrder>lambdaQuery()
                .and(w -> w.isNull(PlanWorkOrder::getFinished).or().ne(PlanWorkOrder::getFinished, "已完工"))
                .orderByDesc(PlanWorkOrder::getStartDate).orderByDesc(PlanWorkOrder::getId);
        if (keyword != null && !keyword.isBlank()) {
            query.and(w -> w.like(PlanWorkOrder::getPlanWoNo, keyword).or().like(PlanWorkOrder::getName, keyword)
                    .or().like(PlanWorkOrder::getCustomer, keyword).or().like(PlanWorkOrder::getMaterial, keyword)
                    .or().like(PlanWorkOrder::getSpec, keyword).or().like(PlanWorkOrder::getMold, keyword));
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
    public ApiResponse<Map<String, Object>> sync() {
        return ApiResponse.ok(syncService.syncFromWorkOrders());
    }
}