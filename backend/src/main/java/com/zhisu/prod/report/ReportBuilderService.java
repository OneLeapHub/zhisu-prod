package com.zhisu.prod.report;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhisu.prod.common.BusinessDate;
import com.zhisu.prod.plan.PlanItem;
import com.zhisu.prod.plan.PlanItemMapper;
import com.zhisu.prod.plan.ProductionPlan;
import com.zhisu.prod.plan.ProductionPlanMapper;
import com.zhisu.prod.worklog.WorkLog;
import com.zhisu.prod.worklog.WorkLogMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * 根据当日已发布生产计划 + 报工记录生成/刷新生产报表草稿。
 * 已存在的草稿会保留人工录入的 today/daily 数据，只同步机台、作业者、状态等基础信息。
 */
@Service
@RequiredArgsConstructor
public class ReportBuilderService {
    private final ProductionPlanMapper planMapper;
    private final PlanItemMapper planItemMapper;
    private final WorkLogMapper workLogMapper;
    private final ProductionReportMapper reportMapper;
    private final ObjectMapper objectMapper;

    /**
     * 定时任务调用：自动补齐昨天、今天已发布计划对应的生产报表草稿。
     * 已发布报表不重复改动；已存在草稿会按最新计划/报工数据刷新，并保留人工录入的日产量。
     */
    @Transactional
    public int autoGenerateRecent() {
        LocalDate today = BusinessDate.todayDate();
        List<ProductionPlan> plans = planMapper.selectList(Wrappers.<ProductionPlan>lambdaQuery()
                .ge(ProductionPlan::getPlanDate, today.minusDays(1))
                .le(ProductionPlan::getPlanDate, today));
        int generated = 0;
        for (ProductionPlan plan : plans) {
            if (plan.getPlanDate() == null) continue;
            ProductionReport latest = reportMapper.selectOne(Wrappers.<ProductionReport>lambdaQuery()
                    .eq(ProductionReport::getReportDate, plan.getPlanDate())
                    .orderByDesc(ProductionReport::getVersion).last("LIMIT 1"));
            if (latest != null && !"草稿".equals(latest.getStatus())) continue;
            if (generateDraft(plan.getPlanDate()) != null) generated++;
        }
        return generated;
    }

    /**
     * 生成或刷新指定日期的生产报表草稿。
     * 当日没有已发布生产计划明细时返回 null。
     */
    @Transactional
    public ProductionReport generateDraft(LocalDate date) {
        ProductionPlan plan = planMapper.selectOne(Wrappers.<ProductionPlan>lambdaQuery()
                .eq(ProductionPlan::getPlanDate, date).last("LIMIT 1"));
        if (plan == null) return null;
        List<PlanItem> items = planItemMapper.selectList(Wrappers.<PlanItem>lambdaQuery()
                .eq(PlanItem::getPlanId, plan.getId())
                .orderByAsc(PlanItem::getSortOrder).orderByAsc(PlanItem::getId));
        if (items == null || items.isEmpty()) return null;

        List<WorkLog> logs = workLogMapper.selectList(Wrappers.<WorkLog>lambdaQuery()
                .eq(WorkLog::getLogDate, date)
                .orderByAsc(WorkLog::getSortOrder).orderByAsc(WorkLog::getId));

        // 报工记录按机台号匹配，机台号匹配不到时再按工单号匹配
        Map<String, WorkLog> logByMachine = new HashMap<>();
        Map<String, WorkLog> logByWo = new HashMap<>();
        for (WorkLog log : logs) {
            if (log.getMachine() != null && !log.getMachine().isBlank()) {
                logByMachine.putIfAbsent(log.getMachine().trim(), log);
            }
            if (log.getWoNo() != null && !log.getWoNo().isBlank()) {
                logByWo.putIfAbsent(log.getWoNo().trim(), log);
            }
        }

        ProductionReport latest = reportMapper.selectOne(Wrappers.<ProductionReport>lambdaQuery()
                .eq(ProductionReport::getReportDate, date)
                .orderByDesc(ProductionReport::getVersion).last("LIMIT 1"));
        Map<String, JsonNode> existingByKey = new LinkedHashMap<>();
        if (latest != null && latest.getReportRows() != null && !latest.getReportRows().isBlank()) {
            try {
                JsonNode oldRows = objectMapper.readTree(latest.getReportRows());
                if (oldRows != null && oldRows.isArray()) {
                    for (JsonNode old : oldRows) {
                        String key = rowKey(text(old, "machine"), text(old, "product"));
                        existingByKey.putIfAbsent(key, old);
                    }
                }
            } catch (Exception ignored) {
                // 旧报表内容无法解析时直接按生产计划重建
            }
        }

        ArrayNode rows = objectMapper.createArrayNode();
        Set<String> usedIds = new HashSet<>();
        for (PlanItem item : items) {
            String machine = safe(item.getMachine());
            String product = safe(item.getName());
            String key = rowKey(machine, product);
            JsonNode old = existingByKey.get(key);
            WorkLog log = logByMachine.get(machine.trim());
            if (log == null) log = logByWo.get(safe(item.getWoNo()).trim());

            ObjectNode row = objectMapper.createObjectNode();
            String id = old != null ? text(old, "id") : "";
            if (id.isBlank() || usedIds.contains(id)) {
                id = item.getRowId() != null && !item.getRowId().isBlank()
                        ? item.getRowId() : "rep_" + (item.getId() == null ? UUID.randomUUID().toString().substring(0, 8) : item.getId());
            }
            usedIds.add(id);
            row.put("id", id);
            row.put("machine", machine);
            String state = log != null && !safe(log.getState()).isBlank() ? safe(log.getState()) : safe(item.getMachineState());
            row.put("state", state);
            String operator = log != null ? safe(log.getOperator()) : "";
            if (operator.isBlank() && old != null) operator = text(old, "operator");
            row.put("operator", operator);
            row.put("material", safe(item.getMaterial()));
            row.put("product", product);
            row.put("orderDate", item.getReleaseDate() == null ? "" : item.getReleaseDate().format(DateTimeFormatter.ofPattern("MM/dd")));
            row.put("orderQty", number(item.getReqQty() != null ? item.getReqQty() : item.getQty()));

            ObjectNode daily = buildDaily(date, old);
            row.set("daily", daily);
            int day = date.getDayOfMonth();
            double today = 0;
            if (old != null && old.has("today") && old.get("today").isNumber()) {
                today = old.get("today").asDouble();
            } else if (daily.has(String.valueOf(day)) && daily.get(String.valueOf(day)).isNumber()) {
                today = daily.get(String.valueOf(day)).asDouble();
            }
            row.put("today", today);
            String shift = old != null && !text(old, "shift").isBlank() ? text(old, "shift") : "白班";
            row.put("shift", shift);
            rows.add(row);
        }

        try {
            String json = objectMapper.writeValueAsString(rows);
            if (latest != null && "草稿".equals(latest.getStatus())) {
                latest.setReportRows(json);
                reportMapper.updateById(latest);
                return reportMapper.selectById(latest.getId());
            }
            int version = latest == null ? 1 : latest.getVersion() + 1;
            ProductionReport report = new ProductionReport();
            report.setReportDate(date);
            report.setVersion(version);
            report.setStatus("草稿");
            report.setReportRows(json);
            reportMapper.insert(report);
            return reportMapper.selectById(report.getId());
        } catch (Exception e) {
            throw new IllegalStateException("生成生产报表失败：" + e.getMessage(), e);
        }
    }

    public int countRows(ProductionReport report) {
        if (report == null || report.getReportRows() == null || report.getReportRows().isBlank()) return 0;
        try {
            JsonNode rows = objectMapper.readTree(report.getReportRows());
            return rows != null && rows.isArray() ? rows.size() : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private ObjectNode buildDaily(LocalDate date, JsonNode old) {
        ObjectNode daily = objectMapper.createObjectNode();
        JsonNode oldDaily = old == null ? null : old.get("daily");
        for (int i = 1; i <= 31; i++) {
            String k = String.valueOf(i);
            if (oldDaily != null && oldDaily.has(k) && oldDaily.get(k).isNumber()) {
                daily.put(k, oldDaily.get(k).asDouble());
            } else if (oldDaily != null && oldDaily.has(k) && oldDaily.get(k).isNull()) {
                daily.putNull(k);
            } else if (i == date.getDayOfMonth()) {
                daily.put(k, 0);
            } else {
                daily.putNull(k);
            }
        }
        return daily;
    }

    private double number(BigDecimal v) {
        return v == null ? 0 : v.doubleValue();
    }

    private String rowKey(String machine, String product) {
        return safe(machine).trim() + "|" + safe(product).trim();
    }

    private String safe(String s) {
        return s == null ? "" : s;
    }

    private String text(JsonNode node, String field) {
        if (node == null || !node.hasNonNull(field)) return "";
        return node.get(field).asText("");
    }
}