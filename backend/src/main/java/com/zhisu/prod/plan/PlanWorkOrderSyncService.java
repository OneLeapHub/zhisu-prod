package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.system.SettingService;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 工单数据串联：
 * 1. 金蝶工单 -> 排产编制“可用工单”（排除已完工，并按工单号去重）；
 * 2. 工单状态变化（开工/完工）时，实时同步可用工单表，避免 PC 和移动端看到旧状态。
 */
@Service
@RequiredArgsConstructor
public class PlanWorkOrderSyncService {
    private final PlanWorkOrderMapper mapper;
    private final WorkOrderMapper workOrderMapper;
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;

    @Transactional
    public Map<String, Object> syncFromWorkOrders() {
        LocalDateTime now = LocalDateTime.now();
        String fromText = settingService.get("kingdeeDateFrom", "2026-08-01");
        String toText = settingService.get("kingdeeDateTo", "2027-02-28");
        LocalDate rangeFrom = LocalDate.parse(fromText.substring(0, 10));
        LocalDate rangeTo = LocalDate.parse(toText.substring(0, 10));
        List<WorkOrder> orders = workOrderMapper.selectList(Wrappers.<WorkOrder>lambdaQuery()
                .eq(WorkOrder::getSource, "KINGDEE")
                .and(w -> w.isNull(WorkOrder::getStatus).or().ne(WorkOrder::getStatus, "已完工"))
                .ge(WorkOrder::getOrderDate, rangeFrom)
                .le(WorkOrder::getOrderDate, rangeTo)
                .orderByDesc(WorkOrder::getOrderDate)
                .orderByDesc(WorkOrder::getId));
        if (orders.isEmpty()) {
            throw new BusinessException("暂无可同步的金蝶工单，请先到工单管理同步金蝶工单");
        }
        int inserted = 0;
        int updated = 0;
        Set<String> activeNos = new HashSet<>();
        for (WorkOrder wo : orders) {
            String planWoNo = wo.getOrderNo();
            if (planWoNo == null || planWoNo.isBlank()) continue;
            activeNos.add(planWoNo);
            PlanWorkOrder p = mapper.findAnyByNo(planWoNo);
            if (p != null && Integer.valueOf(1).equals(p.getDeleted())) {
                mapper.hardDeleteById(p.getId());
                p = null;
            }
            boolean creating = p == null;
            if (creating) p = new PlanWorkOrder();
            p.setPlanWoNo(planWoNo);
            p.setName(cut(wo.getName(), 128));
            p.setMaterial(cut(wo.getMaterial(), 64));
            p.setFinished(cut(wo.getStatus(), 128));
            p.setSpec(cut(wo.getModel(), 128));
            p.setQty(wo.getReqQty() == null ? BigDecimal.ZERO : wo.getReqQty());
            p.setStartDate(wo.getStartDate());
            p.setReleaseDate(wo.getOrderDate());
            p.setSales(cut(wo.getSales(), 64));
            p.setCustomer(cut(wo.getCustomer(), 128));
            p.setMold(cut(wo.getMold(), 64));
            p.setProcess(cut(wo.getProcess(), 64));
            p.setRemark(cut(wo.getRemark(), 500));
            if (creating) {
                if (p.getCavities() == null) p.setCavities(1);
                p.setDeleted(0);
                mapper.insert(p);
                inserted++;
            } else {
                mapper.updateById(p);
                updated++;
            }
        }
        int removed = 0;
        List<PlanWorkOrder> stale = mapper.selectList(Wrappers.<PlanWorkOrder>lambdaQuery()
                .notIn(PlanWorkOrder::getPlanWoNo, activeNos));
        for (PlanWorkOrder p : stale) {
            mapper.hardDeleteById(p.getId());
            removed++;
        }
        int total = activeNos.size();
        SyncLog log = new SyncLog();
        log.setSource("KINGDEE_PLAN_WORK_ORDER");
        log.setDirection("pull");
        log.setStatus("SUCCESS");
        log.setTotalCount(total);
        log.setSuccessCount(inserted + updated);
        log.setMessage("可用工单同步完成（" + rangeFrom + " 至 " + rangeTo + "）：共 " + total + " 条（已排除已完工；新增 " + inserted + "，更新 " + updated + (removed > 0 ? "，清理 " + removed : "") + "）");
        log.setStartedAt(now);
        log.setFinishedAt(LocalDateTime.now());
        syncLogMapper.insert(log);
        settingService.put("planWosSyncAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), "可用工单最近同步时间");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", log.getId());
        result.put("syncLogId", log.getId());
        result.put("totalCount", total);
        result.put("insertedCount", inserted);
        result.put("updatedCount", updated);
        result.put("removedCount", removed);
        result.put("syncedAt", now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        result.put("message", log.getMessage());
        return result;
    }

    /**
     * 单个工单状态变化后立即同步可用工单表：已完工移出可用列表，待开工/生产中更新状态。
     */
    public void syncOne(WorkOrder wo) {
        if (wo == null || wo.getOrderNo() == null || wo.getOrderNo().isBlank()) return;
        PlanWorkOrder existing = mapper.findAnyByNo(wo.getOrderNo());
        if (existing == null) return;
        if ("已完工".equals(wo.getStatus())) {
            mapper.hardDeleteById(existing.getId());
            return;
        }
        existing.setFinished(cut(wo.getStatus(), 128));
        existing.setQty(wo.getReqQty() == null ? BigDecimal.ZERO : wo.getReqQty());
        existing.setStartDate(wo.getStartDate());
        mapper.updateById(existing);
    }

    private String cut(String s, int maxLen) {
        if (s == null) return null;
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}