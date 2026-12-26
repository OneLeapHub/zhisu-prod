package com.zhisu.prod.report;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhisu.prod.common.BusinessDate;
import com.zhisu.prod.order.WorkOrder;
import com.zhisu.prod.order.WorkOrderMapper;
import com.zhisu.prod.plan.PlanItem;
import com.zhisu.prod.plan.PlanItemMapper;
import com.zhisu.prod.plan.PlanWorkOrderSyncService;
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
 *
 * 生产报表「下单日期」为累积列表：同一机台+产品可累计多张下单，按日期先后依次抵扣生产数量；
 * 某张下单差额 = 0 时自动完工，并从下单日期中移除该日期。
 */
@Service
@RequiredArgsConstructor
public class ReportBuilderService {
    private final ProductionPlanMapper planMapper;
    private final PlanItemMapper planItemMapper;
    private final WorkLogMapper workLogMapper;
    private final ProductionReportMapper reportMapper;
    private final ObjectMapper objectMapper;
    private final WorkOrderMapper workOrderMapper;
    private final PlanWorkOrderSyncService planWorkOrderSyncService;

    /**
     * 定时任务调用：自动补齐昨天、今天已发布计划对应的生产报表草稿。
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

        // 只有已确认开工的报工记录才回填到生产报表（作业者/机台状态）
        List<WorkLog> logs = workLogMapper.selectList(Wrappers.<WorkLog>lambdaQuery()
                .eq(WorkLog::getLogDate, date)
                .eq(WorkLog::getStarted, 1)
                .orderByAsc(WorkLog::getSortOrder).orderByAsc(WorkLog::getId));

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
        Map<String, JsonNode> existingByKey = rowsByKey(latest);
        ProductionReport previous = reportMapper.selectOne(Wrappers.<ProductionReport>lambdaQuery()
                .lt(ProductionReport::getReportDate, date)
                .orderByDesc(ProductionReport::getReportDate).orderByDesc(ProductionReport::getVersion).last("LIMIT 1"));
        Map<String, JsonNode> previousByKey = rowsByKey(previous);

        ArrayNode rows = objectMapper.createArrayNode();
        Set<String> usedIds = new HashSet<>();
        for (PlanItem item : items) {
            String machine = safe(item.getMachine());
            String product = safe(item.getName());
            String key = rowKey(machine, product);
            JsonNode old = existingByKey.get(key);
            JsonNode prev = previousByKey.get(key);
            JsonNode base = old != null ? old : prev;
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

            ObjectNode daily = buildDaily(date, base);
            row.set("daily", daily);
            int day = date.getDayOfMonth();
            double today = 0;
            if (old != null && old.has("today") && old.get("today").isNumber()) {
                today = old.get("today").asDouble();
            } else if (daily.has(String.valueOf(day)) && daily.get(String.valueOf(day)).isNumber()) {
                today = daily.get(String.valueOf(day)).asDouble();
            }
            row.put("today", today);
            String shift = old != null && !text(old, "shift").isBlank() ? text(old, "shift")
                    : (prev != null && !text(prev, "shift").isBlank() ? text(prev, "shift") : "白班");
            row.put("shift", shift);

            // 累积下单列表 + 已完成下单键，从上一天/旧版本继承
            ArrayNode orders = objectMapper.createArrayNode();
            Set<String> seenKeys = new HashSet<>();
            JsonNode baseOrders = base == null ? null : base.get("orders");
            if (baseOrders != null && baseOrders.isArray()) {
                orders = baseOrders.deepCopy();
                for (JsonNode o : orders) seenKeys.add(text(o, "key"));
            } else if (base != null && !text(base, "orderDate").isBlank() && text(base, "orderQty") != null && num(base, "orderQty") > 0) {
                ObjectNode o = objectMapper.createObjectNode();
                String d = text(base, "orderDate");
                o.put("key", "legacy|" + d + "|" + product);
                o.put("date", d);
                o.put("sortDate", guessDate(d, date));
                o.put("qty", num(base, "orderQty"));
                o.put("remain", num(base, "orderQty"));
                orders.add(o);
                seenKeys.add(text(o, "key"));
            }
            Set<String> completedKeys = new LinkedHashSet<>();
            JsonNode baseDone = base == null ? null : base.get("completedKeys");
            if (baseDone != null && baseDone.isArray()) for (JsonNode k : baseDone) completedKeys.add(k.asText());
            double completedQty = base == null ? 0 : num(base, "completedQty");

            LocalDate orderDay = item.getReleaseDate() != null ? item.getReleaseDate() : date;
            String orderKey = date + "|" + safe(item.getWoNo()) + "|" + product + "|" + safe(item.getMaterial());
            double orderQty = item.getReqQty() != null && item.getReqQty().doubleValue() > 0
                    ? item.getReqQty().doubleValue()
                    : (item.getQty() == null ? 0 : item.getQty().doubleValue());
            if (orderQty > 0 && !completedKeys.contains(orderKey) && !seenKeys.contains(orderKey)) {
                ObjectNode o = objectMapper.createObjectNode();
                o.put("key", orderKey);
                o.put("date", orderDay.format(DateTimeFormatter.ofPattern("MM/dd")));
                o.put("sortDate", orderDay.toString());
                o.put("qty", orderQty);
                o.put("remain", orderQty);
                o.put("woNo", safe(item.getWoNo()));
                o.put("name", product);
                o.put("material", safe(item.getMaterial()));
                o.put("planDate", date.toString());
                orders.add(o);
            }

            row.set("orders", orders);
            ArrayNode ck = objectMapper.createArrayNode();
            for (String k : completedKeys) ck.add(k);
            row.set("completedKeys", ck);
            row.put("completedQty", completedQty);
            rebalanceRow(date, row);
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

    private Map<String, JsonNode> rowsByKey(ProductionReport report) {
        Map<String, JsonNode> map = new LinkedHashMap<>();
        if (report == null || report.getReportRows() == null || report.getReportRows().isBlank()) return map;
        try {
            JsonNode arr = objectMapper.readTree(report.getReportRows());
            if (arr != null && arr.isArray()) {
                for (JsonNode row : arr) {
                    map.putIfAbsent(rowKey(text(row, "machine"), text(row, "product")), row);
                }
            }
        } catch (Exception ignored) { }
        return map;
    }

    /**
     * 对已保存/发布的报表行执行「下单日期累计 + 先旧后新抵扣 + 差额=0自动完工并删除下单日期」。
     */
    public void rebalanceRows(LocalDate date, ArrayNode rows) {
        if (rows == null) return;
        for (JsonNode row : rows) {
            if (row != null && row.isObject()) rebalanceRow(date, (ObjectNode) row);
        }
    }

    private void rebalanceRow(LocalDate date, ObjectNode row) {
        ArrayNode orders = row.has("orders") && row.get("orders").isArray()
                ? (ArrayNode) row.get("orders") : objectMapper.createArrayNode();
        if (!row.has("orders")) {
            // 兼容旧数据：把单个下单日期 + 数量升级成下单列表
            String od = text(row, "orderDate");
            double oq = num(row, "orderQty");
            if (!od.isBlank() && oq > 0) {
                ObjectNode o = objectMapper.createObjectNode();
                o.put("key", "legacy|" + od + "|" + text(row, "product"));
                o.put("date", od);
                o.put("sortDate", guessDate(od, date));
                o.put("qty", oq);
                o.put("remain", oq);
                orders.add(o);
            }
        }
        Set<String> completedKeys = new LinkedHashSet<>();
        JsonNode ckNode = row.get("completedKeys");
        if (ckNode != null && ckNode.isArray()) for (JsonNode k : ckNode) completedKeys.add(k.asText());
        double completedQty = num(row, "completedQty");

        // 累计生产数量 = 1 日至报表日 daily 之和（当日缺失时回退 today）
        double produced = 0;
        int day = date.getDayOfMonth();
        JsonNode daily = row.get("daily");
        for (int i = 1; i <= day; i++) {
            String k = String.valueOf(i);
            if (daily != null && daily.hasNonNull(k) && daily.get(k).isNumber()) {
                produced += daily.get(k).asDouble();
            } else if (i == day && row.hasNonNull("today") && row.get("today").isNumber()) {
                produced += row.get("today").asDouble();
            }
        }
        double available = Math.max(0, produced - completedQty);

        List<JsonNode> sorted = new ArrayList<>();
        for (JsonNode o : orders) if (o != null && o.isObject()) sorted.add(o);
        sorted.sort(Comparator.comparing(o -> text(o, "sortDate")));

        ArrayNode remainOrders = objectMapper.createArrayNode();
        List<String> dates = new ArrayList<>();
        double remainTotal = 0;
        for (JsonNode oNode : sorted) {
            ObjectNode o = (ObjectNode) oNode;
            double qty = num(o, "qty");
            String oKey = text(o, "key");
            if (qty <= 0) continue;
            if (completedKeys.contains(oKey)) continue;
            if (available >= qty) {
                // 这张下单已填满 -> 自动完工并从下单日期中移除
                available -= qty;
                completedQty += qty;
                completedKeys.add(oKey);
                autoComplete(date, o);
                continue;
            }
            double rem = qty - available;
            available = 0;
            o.put("remain", rem);
            remainOrders.add(o);
            remainTotal += rem;
            String d = text(o, "date");
            if (!d.isBlank() && !dates.contains(d)) dates.add(d);
        }
        row.set("orders", remainOrders);
        ArrayNode ck = objectMapper.createArrayNode();
        for (String k : completedKeys) ck.add(k);
        row.set("completedKeys", ck);
        row.put("completedQty", round(completedQty));
        ArrayNode datesNode = objectMapper.createArrayNode();
        for (String d : dates) datesNode.add(d);
        row.set("orderDates", datesNode);
        row.put("orderDate", String.join("、", dates));
        row.put("orderQty", round(remainTotal));
    }

    private void autoComplete(LocalDate date, JsonNode order) {
        String woNo = text(order, "woNo");
        if (woNo.isBlank()) return;
        String name = text(order, "name");
        var query = Wrappers.<WorkOrder>lambdaQuery().eq(WorkOrder::getOrderNo, woNo);
        if (!name.isBlank()) query.eq(WorkOrder::getName, name);
        query.last("LIMIT 1");
        WorkOrder wo = workOrderMapper.selectOne(query);
        if (wo == null) return;
        if ("已完工".equals(wo.getStatus())) return;
        wo.setStatus("已完工");
        if (wo.getFinishDate() == null) wo.setFinishDate(date);
        if (wo.getStartDate() == null) wo.setStartDate(date);
        if (wo.getDoneQty() == null || wo.getDoneQty().compareTo(BigDecimal.ZERO) == 0) {
            wo.setDoneQty(wo.getReqQty());
        }
        workOrderMapper.updateById(wo);
        planWorkOrderSyncService.syncOne(wo);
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

    private double num(JsonNode node, String field) {
        if (node == null || !node.hasNonNull(field)) return 0;
        JsonNode v = node.get(field);
        if (v.isNumber()) return v.asDouble();
        try { return Double.parseDouble(v.asText()); } catch (Exception e) { return 0; }
    }

    private double round(double v) {
        return Math.round(v * 10000.0) / 10000.0;
    }

    private String guessDate(String mmdd, LocalDate ref) {
        try {
            String[] p = mmdd.trim().split("[/\\-]");
            int m = Integer.parseInt(p[0]);
            int d = Integer.parseInt(p[1]);
            if (p.length >= 3) return String.format("%04d-%02d-%02d", Integer.parseInt(p[0]), Integer.parseInt(p[1]), Integer.parseInt(p[2]));
            int y = ref.getYear();
            if (m > ref.getMonthValue() + 1) y -= 1;
            return String.format("%04d-%02d-%02d", y, m, d);
        } catch (Exception e) {
            return ref.toString();
        }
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