package com.zhisu.prod.attendance;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
@TableName("attendance_setting")
public class AttendanceSetting {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String attMonth;
    private String workerGroup;
    private String empId;
    private BigDecimal stdHours;
    private LocalDateTime updatedAt;
}