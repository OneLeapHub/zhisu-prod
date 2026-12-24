package com.zhisu.prod.report;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@TableName("production_report")
public class ProductionReport {
    @TableId(type = IdType.AUTO)
    private Long id;
    private LocalDate reportDate;
    private Integer version;
    private String status;
    private String reportRows;
    private LocalDateTime publishedAt;
    private String publishedBy;
    private LocalDateTime updatedAt;
}