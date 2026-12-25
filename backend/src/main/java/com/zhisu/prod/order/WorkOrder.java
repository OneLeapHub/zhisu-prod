package com.zhisu.prod.order;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("work_order")
public class WorkOrder {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String orderNo;
    private String customer;
    private String mold;
    private String material;
    private String name;
    private String model;
    private LocalDate orderDate;
    private BigDecimal reqQty;
    private LocalDate startDate;
    /** 报工记录里的实际开工日期（取最早一条已开工报工的 log_date，不落 work_order 表） */
    @TableField(exist = false)
    private LocalDate actualStartDate;
    private LocalDate finishDate;
    private BigDecimal doneQty;
    private String status;
    private String sales;
    private String process;
    private String remark;
    private String planRemark;
    private String source;
    private String externalId;
    @TableLogic
    private Integer deleted;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}