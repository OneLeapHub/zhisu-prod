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
 * 1. 金蝶工单 -> 排产编制“可用工单”（只取注塑车间的明细行，同一工单号可对应多条注塑件工单；排除已完工）；
 * 2. 工单状态变化（开工/完工）时，实时同步可用工单表，避免 PC 和移动端看到旧状态。
 */
@Service
@RequiredArgsConstructor
public class PlanWorkOrderSyncService {
    private final PlanWorkOrderMapper mapper;
    private final WorkOrderMapper workOrderMapper;
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;
    private final ProductionPlanMapper planMapper;
    private final PlanItemMapper planItemMapper;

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
        Set<String> activeKeys = new HashSet<>();
        Set<Long> keepIds = new HashSet<>();
        for (WorkOrder wo : orders) {
            String planWoNo = wo.getOrderNo();
            if (planWoNo == null || planWoNo.isBlank()) continue;
            // 同一工单号在注塑车间有多条注塑件明细行，按 external_id（金蝶 FID:FRowId）区分每一行
            String key = wo.getExternalId();
            if (key == null || key.isBlank()) {
                key = planWoNo + ":" + (wo.getMaterial() == null ? "" : wo.getMaterial()) + ":" + wo.getName();
            }
            activeKeys.add(key);
            PlanWorkOrder p = mapper.findAnyByExternalId(key);
            if (p == null) p = mapper.findLegacy(planWoNo, wo.getMaterial(), wo.getName());
            if (p != null && Integer.valueOf(1).equals(p.getDeleted())) {
                mapper.hardDeleteById(p.getId());
                p = null;
            }
            boolean creating = p == null;
            if (creating) p = new PlanWorkOrder();
            p.setPlanWoNo(planWoNo);
            p.setExternalId(key);
            p.setName(cut(wo.getName(), 128));
            p.setMaterial(cut(wo.getMaterial(), 64));
            p.setFinished("待生产");
            p.setSpec(cut(wo.getModel(), 128));
            p.setQty(wo.getReqQty() == null ? BigDecimal.ZERO : wo.getReqQty());
            p.setStartDate(wo.getStartDate());
            p.setReleaseDate(wo.getOrderDate());
            p.setSales(cut(wo.getSales(), 64));
            p.setCustomer(cut(wo.getCustomer(), 128));
            p.setMold(cut(wo.getMold(), 500));
            p.setWorkshop(cut(wo.getWorkshop(), 64));
            p.setProcess(cut(wo.getProcess(), 64));
            p.setRemark(cut(wo.getRemark(), 500));
            if (wo.getCavities() != null) p.setCavities(wo.getCavities());
            // 系统自己的备注（工单管理里手工填的「备注」），不是金蝶同步过来的工单备注
            p.setPlanRemark(wo.getPlanRemark() == null ? "" : cut(wo.getPlanRemark(), 500));
            if (creating) {
                p.setDeleted(0);
                mapper.insert(p);
                inserted++;
            } else {
                mapper.updateById(p);
                updated++;
            }
            if (p.getId() != null) keepIds.add(p.getId());
        }
        int removed = 0;
        for (PlanWorkOrder p : mapper.selectAllAny()) {
            if (p.getId() == null || !keepIds.contains(p.getId())) {
                mapper.hardDeleteById(p.getId());
                removed++;
            }
        }
        // 工单状态以是否已排入已发布生产计划为准：已排入 -> 生产中；其余 -> 待生产
        refreshPublishedStatus();
        int total = activeKeys.size();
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
     * 车间主管编制计划工单状态规则：
     * 已排入任意“已发布”生产计划的工单 -> 生产中；其余可用工单 -> 待生产。
     */
    public void refreshPublishedStatus() {
        List<ProductionPlan> plans = planMapper.selectList(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getStatus, "已发布"));
        Set<Long> pwoIds = new HashSet<>();
        Set<String> noNameKeys = new HashSet<>();
        Set<String> noMatNameKeys = new HashSet<>();
        if (!plans.isEmpty()) {
            List<Long> planIds = plans.stream().map(ProductionPlan::getId).filter(java.util.Objects::nonNull).toList();
            if (!planIds.isEmpty()) {
                List<PlanItem> items = planItemMapper.selectList(Wrappers.<PlanItem>lambdaQuery().in(PlanItem::getPlanId, planIds));
                for (PlanItem it : items) {
                    if (it.getWoId() != null && it.getWoId().startsWith("pwo_")) {
                        try { pwoIds.add(Long.parseLong(it.getWoId().substring(4))); } catch (Exception ignored) { }
                    }
                    if (it.getWoNo() != null && !it.getWoNo().isBlank()) {
                        String no = it.getWoNo().trim();
                        String name = it.getName() == null ? "" : it.getName().trim();
                        String mat = it.getMaterial() == null ? "" : it.getMaterial().trim();
                        if (!name.isEmpty()) noNameKeys.add(no + "|" + name);
                        noMatNameKeys.add(no + "|" + mat + "|" + name);
                    }
                }
            }
        }
        for (PlanWorkOrder p : mapper.selectAllAny()) {
            if (p.getId() == null || Integer.valueOf(1).equals(p.getDeleted())) continue;
            String no = p.getPlanWoNo() == null ? "" : p.getPlanWoNo().trim();
            String name = p.getName() == null ? "" : p.getName().trim();
            String mat = p.getMaterial() == null ? "" : p.getMaterial().trim();
            boolean inPlan = pwoIds.contains(p.getId())
                    || noNameKeys.contains(no + "|" + name)
                    || noMatNameKeys.contains(no + "|" + mat + "|" + name);
            String target = inPlan ? "生产中" : "待生产";
            if (!target.equals(p.getFinished())) {
                p.setFinished(target);
                mapper.updateById(p);
            }
        }
    }

    private boolean isInPublishedPlan(PlanWorkOrder p) {
        if (p == null) return false;
        List<ProductionPlan> plans = planMapper.selectList(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getStatus, "已发布"));
        if (plans.isEmpty()) return false;
        List<Long> planIds = plans.stream().map(ProductionPlan::getId).filter(java.util.Objects::nonNull).toList();
        if (planIds.isEmpty()) return false;
        List<PlanItem> items = planItemMapper.selectList(Wrappers.<PlanItem>lambdaQuery().in(PlanItem::getPlanId, planIds));
        String no = p.getPlanWoNo() == null ? "" : p.getPlanWoNo().trim();
        String name = p.getName() == null ? "" : p.getName().trim();
        String mat = p.getMaterial() == null ? "" : p.getMaterial().trim();
        for (PlanItem it : items) {
            if (it.getWoId() != null && it.getWoId().equals("pwo_" + p.getId())) return true;
            if (it.getWoNo() != null && it.getWoNo().trim().equals(no)) {
                String n = it.getName() == null ? "" : it.getName().trim();
                String m = it.getMaterial() == null ? "" : it.getMaterial().trim();
                if (n.equals(name) || m.equals(mat)) return true;
            }
        }
        return false;
    }

    /**
     * 单个工单状态变化后立即同步可用工单表：已完工移出可用列表，其余仅同步数量/日期等基础信息，
     * 状态由是否进入已发布计划决定（保持“已排入=生产中，其余=待生产”）。
     */
    public void syncOne(WorkOrder wo) {
        if (wo == null || wo.getOrderNo() == null || wo.getOrderNo().isBlank()) return;
        PlanWorkOrder existing = wo.getExternalId() == null || wo.getExternalId().isBlank()
                ? null : mapper.findAnyByExternalId(wo.getExternalId());
        if (existing == null) existing = mapper.findLegacy(wo.getOrderNo(), wo.getMaterial(), wo.getName());
        if (existing == null) return;
        if ("已完工".equals(wo.getStatus())) {
            mapper.hardDeleteById(existing.getId());
            return;
        }
        if (wo.getExternalId() != null && !wo.getExternalId().isBlank()) existing.setExternalId(wo.getExternalId());
        existing.setFinished(isInPublishedPlan(existing) ? "生产中" : "待生产");
        existing.setQty(wo.getReqQty() == null ? BigDecimal.ZERO : wo.getReqQty());
        existing.setStartDate(wo.getStartDate());
        if (wo.getCavities() != null) existing.setCavities(wo.getCavities());
        existing.setWorkshop(cut(wo.getWorkshop(), 64));
        existing.setPlanRemark(wo.getPlanRemark() == null ? "" : cut(wo.getPlanRemark(), 500));
        mapper.updateById(existing);
    }

    private String cut(String s, int maxLen) {
        if (s == null) return null;
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}