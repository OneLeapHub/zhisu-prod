package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("plan_work_order")
public class PlanWorkOrder {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String planWoNo;
    /** 对应金蝶工单明细行标识（work_order.external_id） */
    private String externalId;
    private String name;
    private String material;
    private String finished;
    private String spec;
    private BigDecimal qty;
    private LocalDate startDate;
    private LocalDate releaseDate;
    private String sales;
    private String customer;
    private String mold;
    private String workshop;
    private String process;
    private String remark;
    private Integer cavities;
    private String planRemark;
    @TableLogic
    private Integer deleted;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}