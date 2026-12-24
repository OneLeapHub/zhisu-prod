package com.zhisu.prod.employee;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.zhisu.prod.auth.SysUser;
import com.zhisu.prod.auth.SysUserMapper;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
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
        SysUser user = userMapper.selectOne(Wrappers.<SysUser>lambdaQuery().eq(SysUser::getUsername, username));
        if (user == null) throw new BusinessException(401, "用户不存在");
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
        BigDecimal hours = toDecimal(body.get("machineHours"), BigDecimal.ZERO);
        if (hours.signum() < 0) throw new BusinessException("总机时不能小于 0");
        if (hours.compareTo(new BigDecimal("24")) > 0) throw new BusinessException("总机时不能超过 24 小时");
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
        entity.setEmployeeName(user.getDisplayName());
        entity.setOperator(operator);
        entity.setMachine(machine);
        entity.setProductionLine(text(body.get("productionLine"), "").trim());
        entity.setOperationMethod(text(body.get("operationMethod"), "").trim());
        entity.setDefectQty(defectQty);
        entity.setDefectDesc(text(body.get("defectDesc"), "").trim());
        entity.setShift(shift);
        entity.setMachineHours(hours);
        entity.setRemark(text(body.get("remark"), "").trim());
        entity.setAbnormality(text(body.get("abnormality"), "").trim());
        entity.setMaterialCode(text(body.get("materialCode"), "").trim());
        String photo = text(body.get("materialPhoto"), null);
        entity.setMaterialPhoto(photo == null || photo.isBlank() ? null : photo);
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