package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("plan_item")
public class PlanItem {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long planId;
    private String rowId;
    private String woId;
    private String woNo;
    private String machine;
    private String machineState;
    private String name;
    private String material;
    private String finishedState;
    private String spec;
    private BigDecimal qty;
    private BigDecimal reqQty;
    private LocalDate planDate;
    private LocalDate startDate;
    private LocalDate releaseDate;
    private String sales;
    private String customer;
    private String mold;
    private String process;
    private String remark;
    private String planStatus;
    private Integer sortOrder;
    private Integer deleted;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}