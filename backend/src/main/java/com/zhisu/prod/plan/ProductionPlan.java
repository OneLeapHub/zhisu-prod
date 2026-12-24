package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("production_plan")
public class ProductionPlan {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String planNo;
    private LocalDate planDate;
    private LocalDateTime publishedAt;
    private String status;
    private String createdBy;
    private Integer deleted;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}