package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/v1/plan-qty-changes")
@RequiredArgsConstructor
public class PlanQtyChangeController {
    private final PlanQtyChangeMapper mapper;

    @GetMapping
    public ApiResponse<List<PlanQtyChange>> list(@RequestParam(required = false) String from,
                                                 @RequestParam(required = false) String to,
                                                 @RequestParam(required = false) String product,
                                                 @RequestParam(required = false) String material) {
        var query = Wrappers.<PlanQtyChange>lambdaQuery().orderByDesc(PlanQtyChange::getChangedAt);
        if (from != null && !from.isBlank()) query.ge(PlanQtyChange::getPlanDate, LocalDate.parse(from));
        if (to != null && !to.isBlank()) query.le(PlanQtyChange::getPlanDate, LocalDate.parse(to));
        if (product != null && !product.isBlank()) query.eq(PlanQtyChange::getProductName, product);
        return ApiResponse.ok(mapper.selectList(query));
    }
}