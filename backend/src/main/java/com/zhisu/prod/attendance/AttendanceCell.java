package com.zhisu.prod.attendance;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("attendance_cell")
public class AttendanceCell {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String attMonth;
    private String workerGroup;
    private String empId;
    private String empName;
    private LocalDate attDate;
    private String status;
    private BigDecimal hours;
    private BigDecimal reportHours;
    private String remark;
    private String orders;
    private Integer manual;
    private LocalDateTime updatedAt;
}