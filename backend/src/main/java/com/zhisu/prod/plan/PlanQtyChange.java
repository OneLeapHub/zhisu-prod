package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("plan_qty_change")
public class PlanQtyChange {
    @TableId(type = IdType.AUTO)
    private Long id;
    private LocalDate planDate;
    private String rowId;
    private String woNo;
    private String productName;
    private String machine;
    private BigDecimal beforeQty;
    private BigDecimal deltaQty;
    private BigDecimal afterQty;
    private String reason;
    private String remark;
    private String basisType;
    private String basisText;
    private String basisImg;
    private String changedBy;
    private LocalDateTime changedAt;
}