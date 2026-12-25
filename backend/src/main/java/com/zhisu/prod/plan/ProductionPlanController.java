package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.report.ReportBuilderService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
@RequestMapping("/api/v1/production-plans")
@RequiredArgsConstructor
public class ProductionPlanController {
    private final ProductionPlanMapper planMapper;
    private final PlanItemMapper itemMapper;
    private final PlanQtyChangeMapper changeMapper;
    private final ReportBuilderService reportBuilderService;

    @Value("${app.business-date:2026-12-22}")
    private String businessDate;

    @Data
    public static class PublishRequest {
        private LocalDate planDate;
        private List<PlanItem> items;
    }

    @GetMapping
    public ApiResponse<Map<String, Object>> byDate(@RequestParam(required = false) String date) {
        LocalDate d = (date == null || date.isBlank()) ? com.zhisu.prod.common.BusinessDate.todayDate() : LocalDate.parse(date);
        ProductionPlan plan = planMapper.selectOne(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getPlanDate, d).last("LIMIT 1"));
        if (plan == null) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("planDate", d.toString());
            empty.put("status", "未发布");
            empty.put("items", List.of());
            return ApiResponse.ok(empty);
        }
        return ApiResponse.ok(toView(plan));
    }

    @GetMapping("/list")
    public ApiResponse<List<Map<String, Object>>> list(@RequestParam(required = false) String from,
                                                       @RequestParam(required = false) String to) {
        var query = Wrappers.<ProductionPlan>lambdaQuery().orderByDesc(ProductionPlan::getPlanDate);
        if (from != null && !from.isBlank()) query.ge(ProductionPlan::getPlanDate, LocalDate.parse(from));
        if (to != null && !to.isBlank()) query.le(ProductionPlan::getPlanDate, LocalDate.parse(to));
        List<Map<String, Object>> result = new ArrayList<>();
        for (ProductionPlan plan : planMapper.selectList(query)) result.add(toView(plan));
        return ApiResponse.ok(result);
    }

    @PostMapping("/publish")
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> publish(@RequestBody PublishRequest req) {
        if (req.getPlanDate() == null) throw new BusinessException("计划日期不能为空");
        if (req.getItems() == null || req.getItems().isEmpty()) throw new BusinessException("计划明细不能为空");
        for (PlanItem item : req.getItems()) {
            if (item.getMachine() == null || item.getMachine().isBlank() || "未分配".equals(item.getMachine())) {
                throw new BusinessException("存在未分配机台的明细，不能发布");
            }
            if (item.getMachineState() == null || item.getMachineState().isBlank()) throw new BusinessException("机台状态不能为空");
            if (item.getQty() != null && item.getQty().compareTo(BigDecimal.ZERO) > 0
                    && (item.getWoNo() == null || item.getWoNo().isBlank())) {
                throw new BusinessException("存在计划数量大于 0 但未关联工单的明细");
            }
        }
        ProductionPlan plan = planMapper.selectOne(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getPlanDate, req.getPlanDate()).last("LIMIT 1"));
        LocalDateTime now = LocalDateTime.now();
        String username = currentUser();
        if (plan == null) {
            plan = new ProductionPlan();
            plan.setPlanNo("PL-" + req.getPlanDate().format(DateTimeFormatter.BASIC_ISO_DATE) + "-" + String.format("%03d", (System.currentTimeMillis() / 1000) % 1000));
            plan.setPlanDate(req.getPlanDate());
            plan.setPublishedAt(now);
            plan.setStatus("已发布");
            plan.setCreatedBy(username);
            planMapper.insert(plan);
        } else {
            plan.setPublishedAt(now);
            plan.setStatus("已发布");
            plan.setCreatedBy(username);
            planMapper.updateById(plan);
            itemMapper.delete(Wrappers.<PlanItem>lambdaQuery().eq(PlanItem::getPlanId, plan.getId()));
        }
        int order = 0;
        for (PlanItem item : req.getItems()) {
            item.setId(null);
            item.setPlanId(plan.getId());
            if (item.getRowId() == null || item.getRowId().isBlank()) item.setRowId("pi_" + UUID.randomUUID().toString().replace("-", "").substring(0, 8));
            if (item.getPlanDate() == null) item.setPlanDate(req.getPlanDate());
            if (item.getQty() == null) item.setQty(item.getReqQty() == null ? BigDecimal.ZERO : item.getReqQty());
            if (item.getReqQty() == null) item.setReqQty(item.getQty());
            item.setPlanStatus("已发布");
            item.setSortOrder(order++);
            itemMapper.insert(item);
        }
        // 生产计划发布后自动生成/刷新当日生产报表草稿
        reportBuilderService.generateDraft(req.getPlanDate());
        return ApiResponse.ok(toView(planMapper.selectById(plan.getId())));
    }

    @PostMapping("/revoke-today")
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> revokeToday(@RequestBody(required = false) Map<String, Object> body) {
        LocalDate d = body != null && body.get("date") != null ? LocalDate.parse(String.valueOf(body.get("date"))) : com.zhisu.prod.common.BusinessDate.todayDate();
        ProductionPlan plan = planMapper.selectOne(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getPlanDate, d).last("LIMIT 1"));
        int count = 0;
        if (plan != null) {
            count = itemMapper.delete(Wrappers.<PlanItem>lambdaQuery().eq(PlanItem::getPlanId, plan.getId()));
            planMapper.deleteById(plan.getId());
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("revoked", true);
        result.put("date", d.toString());
        result.put("deletedItems", count);
        return ApiResponse.ok(result);
    }

    @PostMapping("/by-date/{date}/items/{rowId}/qty-change")
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> changeQty(@PathVariable String date, @PathVariable String rowId,
                                                      @RequestBody Map<String, Object> body) {
        LocalDate d = LocalDate.parse(date);
        ProductionPlan plan = planMapper.selectOne(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getPlanDate, d).last("LIMIT 1"));
        if (plan == null) throw new BusinessException(404, "该日期尚未发布生产计划");
        PlanItem item = itemMapper.selectOne(Wrappers.<PlanItem>lambdaQuery()
                .eq(PlanItem::getPlanId, plan.getId()).eq(PlanItem::getRowId, rowId).last("LIMIT 1"));
        if (item == null) throw new BusinessException(404, "计划明细不存在");
        Object deltaObj = body.get("deltaQty") != null ? body.get("deltaQty") : body.get("delta");
        if (deltaObj == null) throw new BusinessException("变更数量不能为空");
        BigDecimal delta;
        try {
            delta = new BigDecimal(String.valueOf(deltaObj));
        } catch (NumberFormatException e) {
            throw new BusinessException("变更数量格式不正确");
        }
        if (delta.compareTo(BigDecimal.ZERO) == 0) throw new BusinessException("变更数量不能为 0");
        BigDecimal before = item.getQty();
        BigDecimal after = before.add(delta);
        if (after.compareTo(BigDecimal.ZERO) < 0) throw new BusinessException("变更后的数量不能小于 0");
        String basisType = str(body.get("basisType"));
        String basisText = str(body.get("basisText"));
        String basisImg = str(body.get("basisImg"));
        if ("通知人".equals(basisType)) {
            if (basisText == null || basisText.isBlank()) throw new BusinessException("请填写变更依据通知人");
            basisImg = null;
        } else if ("群消息截图".equals(basisType)) {
            if (basisImg == null || basisImg.isBlank()) throw new BusinessException("请上传群消息截图");
            basisText = null;
        }
        item.setQty(after);
        itemMapper.updateById(item);

        PlanQtyChange change = new PlanQtyChange();
        change.setPlanDate(d);
        change.setRowId(rowId);
        change.setWoNo(item.getWoNo());
        change.setProductName(item.getName());
        change.setMachine(item.getMachine());
        change.setBeforeQty(before);
        change.setDeltaQty(delta);
        change.setAfterQty(after);
        change.setReason(str(body.get("reason")));
        change.setRemark(str(body.get("remark")));
        change.setBasisType(basisType);
        change.setBasisText(basisText);
        change.setBasisImg(basisImg);
        change.setChangedBy(currentUser());
        change.setChangedAt(LocalDateTime.now());
        changeMapper.insert(change);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", change.getId());
        result.put("change", change);
        result.put("item", item);
        return ApiResponse.ok(result);
    }

    @GetMapping("/by-date/{date}/items/{rowId}/qty-changes")
    public ApiResponse<List<PlanQtyChange>> changeHistory(@PathVariable String date, @PathVariable String rowId) {
        return ApiResponse.ok(changeMapper.selectList(Wrappers.<PlanQtyChange>lambdaQuery()
                .eq(PlanQtyChange::getPlanDate, LocalDate.parse(date)).eq(PlanQtyChange::getRowId, rowId)
                .orderByDesc(PlanQtyChange::getChangedAt)));
    }

    private Map<String, Object> toView(ProductionPlan plan) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", plan.getId());
        view.put("planNo", plan.getPlanNo());
        view.put("date", plan.getPlanDate().toString());
        view.put("planDate", plan.getPlanDate().toString());
        view.put("status", plan.getStatus());
        view.put("publishedAt", plan.getPublishedAt());
        view.put("createdBy", plan.getCreatedBy());
        view.put("items", itemMapper.selectList(Wrappers.<PlanItem>lambdaQuery()
                .eq(PlanItem::getPlanId, plan.getId()).orderByAsc(PlanItem::getSortOrder)));
        return view;
    }

    private String currentUser() {
        try {
            return SecurityContextHolder.getContext().getAuthentication().getName();
        } catch (Exception e) {
            return "system";
        }
    }

    private String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }
}