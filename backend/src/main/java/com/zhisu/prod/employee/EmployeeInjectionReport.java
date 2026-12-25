package com.zhisu.prod.employee;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("employee_injection_report")
public class EmployeeInjectionReport {
    @TableId(type = IdType.AUTO)
    private Long id;
    private LocalDate workDate;
    private String employeeUsername;
    private String employeeName;
    private String operator;
    private String machine;
    private String machineCode;
    private String productionLine;
    private String workshop;
    private String operationMethod;
    private String machineType;
    private String productName;
    private String specification;
    private Integer defectQty;
    private String defectDesc;
    private String shift;
    private BigDecimal machineHours;
    private String remark;
    private String abnormality;
    private String materialCode;
    private String materialPhoto;
    private String materialTagPhoto;
    private BigDecimal productionQty;
    private BigDecimal qualifiedQty;
    private String productCodeStart;
    private String productCodeEnd;
    private String labelPhoto;
    private Integer cavityCount;
    private Integer cavityBlockedCount;
    private Integer moldMaterialTypes;
    private Integer moldBlockedProducts;
    private String robotArm;
    private LocalDateTime abnormalStart;
    private LocalDateTime abnormalEnd;
    private Integer totalMoldShots;
    private String workOrderCode;
    private String status;
    private LocalDateTime submittedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}