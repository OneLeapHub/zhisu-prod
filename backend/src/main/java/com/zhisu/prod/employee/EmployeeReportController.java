package com.zhisu.prod.employee;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.auth.SysUser;
import com.zhisu.prod.auth.SysUserMapper;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.integration.HubIdentityService;
import com.zhisu.prod.integration.IntegrationIdentity;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/v1/employee-reports")
@RequiredArgsConstructor
public class EmployeeReportController {
    private static final Set<String> ALLOWED_STATUS = Set.of("草稿", "已提交");
    private final EmployeeInjectionReportMapper mapper;
    private final SysUserMapper userMapper;
    private final HubIdentityService hubIdentityService;

    @GetMapping("/my")
    @PreAuthorize("hasAnyRole('EMPLOYEE','STAT','SUPERVISOR','ADMIN')")
    public ApiResponse<List<EmployeeInjectionReport>> my(@RequestParam(required = false) String date) {
        String username = currentUsername();
        LocalDate d = parseDate(date);
        List<EmployeeInjectionReport> rows = mapper.selectList(Wrappers.<EmployeeInjectionReport>lambdaQuery()
                .eq(EmployeeInjectionReport::getEmployeeUsername, username)
                .eq(EmployeeInjectionReport::getWorkDate, d)
                .orderByDesc(EmployeeInjectionReport::getId));
        return ApiResponse.ok(rows);
    }

    @PostMapping("/save")
    @PreAuthorize("hasAnyRole('EMPLOYEE','STAT','SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> save(@RequestBody Map<String, Object> body) {
        String username = currentUsername();
        // 集成中心身份以 identity_key 为主键，不要求在本地账号表里另建账号
        String displayName = null;
        IntegrationIdentity hubIdentity = hubIdentityService.findActive(username);
        if (hubIdentity != null) {
            displayName = hubIdentity.getDisplayName();
        } else {
            SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, username));
            if (user == null) throw new BusinessException(401, "用户不存在");
            displayName = user.getDisplayName();
        }
        String status = text(body.get("status"), "草稿");
        if (!ALLOWED_STATUS.contains(status)) throw new BusinessException("不支持的报工状态");
        String operator = text(body.get("operator"), "").trim();
        String machine = text(body.get("machine"), "").trim();
        String shift = text(body.get("shift"), "").trim();
        if ("已提交".equals(status)) {
            if (operator.isEmpty()) throw new BusinessException("请填写操作人员");
            if (machine.isEmpty()) throw new BusinessException("请选择设备机台号");
            if (shift.isEmpty()) throw new BusinessException("请选择班次");
        }
        int defectQty = toInt(body.get("defectQty"), 0);
        if (defectQty < 0) throw new BusinessException("次品数量不能小于 0");
        BigDecimal productionQty = toDecimal(body.get("productionQty"), BigDecimal.ZERO);
        if (productionQty.signum() < 0) throw new BusinessException("生产数量不能小于 0");
        if (productionQty.compareTo(BigDecimal.ZERO) > 0 && BigDecimal.valueOf(defectQty).compareTo(productionQty) > 0) {
            throw new BusinessException("次品数量不能大于生产数量");
        }
        BigDecimal qualifiedQty = productionQty.subtract(BigDecimal.valueOf(defectQty)).max(BigDecimal.ZERO);
        int cavityBlockedCount = toInt(body.get("cavityBlockedCount"), 0);
        if (cavityBlockedCount < 0) throw new BusinessException("本物料型腔堵孔数不能小于 0");
        int moldBlockedProducts = toInt(body.get("moldBlockedProducts"), 0);
        if (moldBlockedProducts < 0) throw new BusinessException("模具型堵孔几种产品不能小于 0");
        int totalMoldShots = toInt(body.get("totalMoldShots"), 0);
        if (totalMoldShots < 0) throw new BusinessException("出模总次数不能小于 0");
        BigDecimal hours = toDecimal(body.get("machineHours"), BigDecimal.ZERO);
        if (hours.signum() < 0) throw new BusinessException("总机时不能小于 0");
        if (hours.compareTo(new BigDecimal("24")) > 0) throw new BusinessException("总机时不能超过 24 小时");
        LocalDateTime abnormalStart = toDateTime(body.get("abnormalStart"), "异常时间起");
        LocalDateTime abnormalEnd = toDateTime(body.get("abnormalEnd"), "异常时间止");
        if (abnormalStart != null && abnormalEnd != null && abnormalEnd.isBefore(abnormalStart)) {
            throw new BusinessException("异常时间止不能早于异常时间起");
        }
        LocalDate workDate = parseDate(text(body.get("workDate"), null));
        Long id = toLong(body.get("id"));
        EmployeeInjectionReport entity = null;
        if (id != null) {
            entity = mapper.selectById(id);
            if (entity == null || !username.equals(entity.getEmployeeUsername())) {
                throw new BusinessException("报工记录不存在或无权修改");
            }
        }
        boolean creating = entity == null;
        if (creating) entity = new EmployeeInjectionReport();
        entity.setWorkDate(workDate);
        entity.setEmployeeUsername(username);
        entity.setEmployeeName(displayName);
        entity.setOperator(operator);
        entity.setMachine(machine);
        entity.setMachineCode(text(body.get("machineCode"), "").trim());
        entity.setProductionLine(text(body.get("productionLine"), "").trim());
        entity.setWorkshop(text(body.get("workshop"), "").trim());
        entity.setOperationMethod(text(body.get("operationMethod"), "").trim());
        String machineType = text(body.get("machineType"), "").trim();
        entity.setMachineType(machineType);
        entity.setProductName(text(body.get("productName"), "").trim());
        entity.setSpecification(text(body.get("specification"), "").trim());
        entity.setDefectQty(defectQty);
        entity.setDefectDesc(text(body.get("defectDesc"), "").trim());
        entity.setShift(shift);
        entity.setMachineHours(hours);
        entity.setRemark(text(body.get("remark"), "").trim());
        entity.setAbnormality(text(body.get("abnormality"), "").trim());
        entity.setMaterialCode(text(body.get("materialCode"), "").trim());
        entity.setProductionQty(productionQty);
        entity.setQualifiedQty(qualifiedQty);
        entity.setProductCodeStart(text(body.get("productCodeStart"), "").trim());
        entity.setProductCodeEnd(text(body.get("productCodeEnd"), "").trim());
        entity.setCavityCount(calcMoldCount(machineType));
        entity.setCavityBlockedCount(cavityBlockedCount);
        entity.setMoldMaterialTypes(calcMoldCount(machineType));
        entity.setMoldBlockedProducts(moldBlockedProducts);
        String robotArm = text(body.get("robotArm"), "").trim();
        entity.setRobotArm(robotArm.isEmpty() ? "否" : robotArm);
        entity.setAbnormalStart(abnormalStart);
        entity.setAbnormalEnd(abnormalEnd);
        entity.setTotalMoldShots(totalMoldShots);
        entity.setWorkOrderCode(text(body.get("workOrderCode"), "").trim());
        entity.setMaterialPhoto(photoOrNull(body.get("materialPhoto")));
        entity.setMaterialTagPhoto(photoOrNull(body.get("materialTagPhoto")));
        entity.setLabelPhoto(photoOrNull(body.get("labelPhoto")));
        entity.setStatus(status);
        if ("已提交".equals(status)) {
            entity.setSubmittedAt(LocalDateTime.now());
        } else if (creating) {
            entity.setSubmittedAt(null);
        }
        if (creating) mapper.insert(entity); else mapper.updateById(entity);
        EmployeeInjectionReport saved = mapper.selectById(entity.getId());
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", saved.getId());
        result.put("record", saved);
        result.put("message", "已提交".equals(status) ? "报工已提交" : "草稿已保存");
        return ApiResponse.ok(result);
    }

    /**
     * PC 管理端 / 车间统计：注塑车间工作明细列表（轻量字段，不含 base64 照片）。
     */
    @GetMapping("/manage")
    @PreAuthorize("hasAnyRole('STAT','MANAGER','ADMIN','VIEWER')")
    public ApiResponse<List<Map<String, Object>>> manageList(
            @RequestParam(required = false) String dateFrom,
            @RequestParam(required = false) String dateTo,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String machine,
            @RequestParam(required = false) String shift,
            @RequestParam(required = false) String keyword) {
        LambdaQueryWrapper<EmployeeInjectionReport> q = Wrappers.lambdaQuery();
        if (notBlank(dateFrom)) q.ge(EmployeeInjectionReport::getWorkDate, parseDate(dateFrom));
        if (notBlank(dateTo)) q.le(EmployeeInjectionReport::getWorkDate, parseDate(dateTo));
        if (notBlank(status)) q.eq(EmployeeInjectionReport::getStatus, status.trim());
        if (notBlank(machine)) q.eq(EmployeeInjectionReport::getMachine, machine.trim());
        if (notBlank(shift)) q.eq(EmployeeInjectionReport::getShift, shift.trim());
        if (notBlank(keyword)) {
            String kw = keyword.trim();
            q.and(w -> w.like(EmployeeInjectionReport::getEmployeeName, kw)
                    .or().like(EmployeeInjectionReport::getOperator, kw)
                    .or().like(EmployeeInjectionReport::getMachine, kw)
                    .or().like(EmployeeInjectionReport::getMaterialCode, kw)
                    .or().like(EmployeeInjectionReport::getDefectDesc, kw)
                    .or().like(EmployeeInjectionReport::getRemark, kw));
        }
        q.orderByDesc(EmployeeInjectionReport::getWorkDate).orderByDesc(EmployeeInjectionReport::getId);
        List<EmployeeInjectionReport> rows = mapper.selectList(q);
        List<Map<String, Object>> result = new ArrayList<>();
        for (EmployeeInjectionReport r : rows) result.add(toListItem(r));
        return ApiResponse.ok(result);
    }

    @GetMapping("/manage/{id}")
    @PreAuthorize("hasAnyRole('STAT','MANAGER','ADMIN','VIEWER')")
    public ApiResponse<EmployeeInjectionReport> manageDetail(@PathVariable Long id) {
        EmployeeInjectionReport row = mapper.selectById(id);
        if (row == null) throw new BusinessException(404, "注塑报工记录不存在");
        return ApiResponse.ok(row);
    }

    @DeleteMapping("/manage/{id}")
    @PreAuthorize("hasAnyRole('MANAGER','ADMIN')")
    @Transactional
    public ApiResponse<Map<String, Object>> manageDelete(@PathVariable Long id) {
        EmployeeInjectionReport row = mapper.selectById(id);
        if (row == null) throw new BusinessException(404, "注塑报工记录不存在");
        mapper.deleteById(id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", id);
        result.put("message", "注塑报工记录已删除");
        return ApiResponse.ok(result);
    }

    private Map<String, Object> toListItem(EmployeeInjectionReport r) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", r.getId());
        item.put("workDate", r.getWorkDate());
        item.put("employeeUsername", r.getEmployeeUsername());
        item.put("employeeName", r.getEmployeeName());
        item.put("operator", r.getOperator());
        item.put("machine", r.getMachine());
        item.put("machineCode", r.getMachineCode());
        item.put("productionLine", r.getProductionLine());
        item.put("workshop", r.getWorkshop());
        item.put("operationMethod", r.getOperationMethod());
        item.put("machineType", r.getMachineType());
        item.put("productName", r.getProductName());
        item.put("specification", r.getSpecification());
        item.put("productionQty", r.getProductionQty());
        item.put("qualifiedQty", r.getQualifiedQty());
        item.put("defectQty", r.getDefectQty());
        item.put("defectDesc", r.getDefectDesc());
        item.put("productCodeStart", r.getProductCodeStart());
        item.put("productCodeEnd", r.getProductCodeEnd());
        item.put("shift", r.getShift());
        item.put("machineHours", r.getMachineHours());
        item.put("cavityCount", r.getCavityCount());
        item.put("cavityBlockedCount", r.getCavityBlockedCount());
        item.put("moldMaterialTypes", r.getMoldMaterialTypes());
        item.put("moldBlockedProducts", r.getMoldBlockedProducts());
        item.put("remark", r.getRemark());
        item.put("robotArm", r.getRobotArm());
        item.put("abnormality", r.getAbnormality());
        item.put("abnormalStart", r.getAbnormalStart());
        item.put("abnormalEnd", r.getAbnormalEnd());
        item.put("totalMoldShots", r.getTotalMoldShots());
        item.put("workOrderCode", r.getWorkOrderCode());
        item.put("materialCode", r.getMaterialCode());
        item.put("hasPhoto", r.getMaterialPhoto() != null && !r.getMaterialPhoto().isBlank());
        item.put("hasTagPhoto", r.getMaterialTagPhoto() != null && !r.getMaterialTagPhoto().isBlank());
        item.put("hasLabelPhoto", r.getLabelPhoto() != null && !r.getLabelPhoto().isBlank());
        item.put("status", r.getStatus());
        item.put("submittedAt", r.getSubmittedAt());
        item.put("createdAt", r.getCreatedAt());
        item.put("updatedAt", r.getUpdatedAt());
        return item;
    }

    private boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    private String photoOrNull(Object o) {
        String s = text(o, null);
        return s == null || s.isBlank() ? null : s;
    }

    private LocalDateTime toDateTime(Object o, String label) {
        if (o == null || String.valueOf(o).isBlank()) return null;
        String s = String.valueOf(o).trim();
        try {
            return LocalDateTime.parse(s, DateTimeFormatter.ISO_LOCAL_DATE_TIME);
        } catch (Exception ignored) { }
        for (String pattern : new String[]{"yyyy-MM-dd HH:mm", "yyyy-MM-dd HH:mm:ss", "yyyy/MM/dd HH:mm", "yyyy/MM/dd HH:mm:ss"}) {
            try {
                return LocalDateTime.parse(s, DateTimeFormatter.ofPattern(pattern));
            } catch (Exception ignored) { }
        }
        try {
            return LocalDate.parse(s.length() > 10 ? s.substring(0, 10) : s).atStartOfDay();
        } catch (Exception e) {
            throw new BusinessException(label + "格式不正确");
        }
    }

    /**
     * 机台类型对应的型腔数 / 模具型物料种类数量：
     * 1*1、1*2、1*4、1*8 = 1；1+1、2+2、4+4、8+8 = 2；1+1+1 = 3。
     */
    private int calcMoldCount(String machineType) {
        if (machineType == null) return 0;
        String t = machineType.replace(" ", "").replace("×", "*").replace("＋", "+");
        if ("1+1+1".equals(t)) return 3;
        if (Set.of("1+1", "2+2", "4+4", "8+8").contains(t)) return 2;
        if (Set.of("1*1", "1*2", "1*4", "1*8").contains(t)) return 1;
        return 0;
    }

    private String currentUsername() {
        try {
            return String.valueOf(SecurityContextHolder.getContext().getAuthentication().getName());
        } catch (Exception e) {
            throw new BusinessException(401, "未登录或登录已过期");
        }
    }

    private LocalDate parseDate(String date) {
        if (date == null || date.isBlank()) return LocalDate.now();
        try {
            return LocalDate.parse(date);
        } catch (Exception e) {
            throw new BusinessException("日期格式应为 YYYY-MM-DD");
        }
    }

    private String text(Object o, String def) {
        return o == null ? def : String.valueOf(o);
    }

    private int toInt(Object o, int def) {
        if (o == null || String.valueOf(o).isBlank()) return def;
        try {
            return new BigDecimal(String.valueOf(o)).intValue();
        } catch (Exception e) {
            throw new BusinessException("次品数量格式不正确");
        }
    }

    private BigDecimal toDecimal(Object o, BigDecimal def) {
        if (o == null || String.valueOf(o).isBlank()) return def;
        try {
            return new BigDecimal(String.valueOf(o));
        } catch (Exception e) {
            throw new BusinessException("总机时格式不正确");
        }
    }

    private Long toLong(Object o) {
        if (o == null || String.valueOf(o).isBlank()) return null;
        try {
            return Long.valueOf(String.valueOf(o));
        } catch (Exception e) {
            throw new BusinessException("记录 ID 不正确");
        }
    }
}