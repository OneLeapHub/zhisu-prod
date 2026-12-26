package com.zhisu.prod.report;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@RestController
@RequestMapping("/api/v1/reports")
@RequiredArgsConstructor
public class ReportController {
    private final ProductionReportMapper mapper;
    private final ObjectMapper objectMapper;
    private final ReportBuilderService reportBuilderService;

    @Value("${app.business-date:2026-12-22}")
    private String businessDate;

    @GetMapping("/current")
    public ApiResponse<Map<String, Object>> current(@RequestParam(required = false) String date) {
        LocalDate d = parseDate(date);
        ProductionReport report = latest(d);
        if (report == null) {
            report = reportBuilderService.generateDraft(d);
        }
        if (report == null) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("reportDate", d.toString());
            empty.put("date", d.toString());
            empty.put("version", 0);
            empty.put("status", "未发布");
            empty.put("rows", List.of());
            empty.put("dirty", false);
            return ApiResponse.ok(empty);
        }
        return ApiResponse.ok(toView(report));
    }

    @GetMapping("/history")
    public ApiResponse<List<Map<String, Object>>> history() {
        List<ProductionReport> list = mapper.selectList(Wrappers.<ProductionReport>lambdaQuery()
                .orderByDesc(ProductionReport::getReportDate).orderByDesc(ProductionReport::getVersion));
        List<Map<String, Object>> result = new ArrayList<>();
        for (ProductionReport r : list) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.getId());
            m.put("date", r.getReportDate().toString());
            m.put("version", r.getVersion());
            m.put("status", r.getStatus());
            m.put("publishedAt", r.getPublishedAt());
            m.put("publishedBy", r.getPublishedBy());
            m.put("label", r.getReportDate().getYear() + "年" + r.getReportDate().getMonthValue() + "月" + r.getReportDate().getDayOfMonth() + "日 注塑生产报表");
            result.add(m);
        }
        return ApiResponse.ok(result);
    }

    @PutMapping("/draft")
    @PreAuthorize("hasAnyRole('STAT','SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> saveDraft(@RequestBody Map<String, Object> body) {
        LocalDate d = parseDate(str(body.get("date")));
        JsonNode rows = objectMapper.valueToTree(body.getOrDefault("rows", List.of()));
        ProductionReport report = saveDraftInternal(d, rows);
        return ApiResponse.ok(toView(report));
    }

    @PostMapping("/publish")
    @PreAuthorize("hasAnyRole('STAT','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> publish(@RequestBody Map<String, Object> body) {
        LocalDate d = parseDate(str(body.get("date")));
        ProductionReport report;
        if (body.get("rows") != null) {
            report = saveDraftInternal(d, objectMapper.valueToTree(body.get("rows")));
        } else {
            report = latest(d);
            if (report == null) throw new BusinessException("请先保存报表草稿");
        }
        List<ProductionReport> oldPublished = mapper.selectList(Wrappers.<ProductionReport>lambdaQuery()
                .eq(ProductionReport::getReportDate, d).eq(ProductionReport::getStatus, "已发布"));
        for (ProductionReport old : oldPublished) {
            if (!Objects.equals(old.getId(), report.getId())) {
                old.setStatus("已归档");
                mapper.updateById(old);
            }
        }
        report.setStatus("已发布");
        report.setPublishedAt(LocalDateTime.now());
        report.setPublishedBy(currentUser());
        mapper.updateById(report);
        return ApiResponse.ok(toView(report));
    }

    @PostMapping("/refresh")
    @PreAuthorize("hasAnyRole('STAT','SUPERVISOR','ADMIN')")
    public ApiResponse<Map<String, Object>> refresh(@RequestBody(required = false) Map<String, Object> body) {
        String date = body == null ? null : str(body.get("date"));
        LocalDate d = parseDate(date);
        ProductionReport report = latest(d);
        if (report == null || "草稿".equals(report.getStatus())) {
            ProductionReport generated = reportBuilderService.generateDraft(d);
            if (generated != null) report = generated;
        }
        if (report == null) throw new BusinessException("当前日期暂无已发布生产计划，无法生成报表");
        return ApiResponse.ok(toView(report));
    }

    private ProductionReport saveDraftInternal(LocalDate date, JsonNode rows) {
        try {
            if (rows != null && rows.isArray()) {
                reportBuilderService.rebalanceRows(date, (ArrayNode) rows);
            }
            String json = objectMapper.writeValueAsString(rows);
            ProductionReport latest = latest(date);
            if (latest != null && "草稿".equals(latest.getStatus())) {
                latest.setReportRows(json);
                mapper.updateById(latest);
                return latest;
            }
            int version = latest == null ? 1 : latest.getVersion() + 1;
            ProductionReport report = new ProductionReport();
            report.setReportDate(date);
            report.setVersion(version);
            report.setStatus("草稿");
            report.setReportRows(json);
            mapper.insert(report);
            return report;
        } catch (Exception e) {
            throw new BusinessException("保存报表失败：" + e.getMessage());
        }
    }

    private ProductionReport latest(LocalDate date) {
        return mapper.selectOne(Wrappers.<ProductionReport>lambdaQuery()
                .eq(ProductionReport::getReportDate, date).orderByDesc(ProductionReport::getVersion).last("LIMIT 1"));
    }

    private Map<String, Object> toView(ProductionReport r) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", r.getId());
        view.put("reportDate", r.getReportDate().toString());
        view.put("date", r.getReportDate().toString());
        view.put("version", r.getVersion());
        view.put("status", r.getStatus());
        view.put("publishedAt", r.getPublishedAt());
        view.put("publishedBy", r.getPublishedBy());
        view.put("updatedAt", r.getUpdatedAt());
        try {
            view.put("rows", objectMapper.readTree(r.getReportRows()));
        } catch (Exception e) {
            view.put("rows", List.of());
        }
        view.put("dirty", "草稿".equals(r.getStatus()));
        return view;
    }

    private LocalDate parseDate(String date) {
        return date == null || date.isBlank() ? com.zhisu.prod.common.BusinessDate.todayDate() : LocalDate.parse(date);
    }

    private String currentUser() {
        try {
            return SecurityContextHolder.getContext().getAuthentication().getName();
        } catch (Exception e) {
            return "system";
        }
    }

    private String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }
}