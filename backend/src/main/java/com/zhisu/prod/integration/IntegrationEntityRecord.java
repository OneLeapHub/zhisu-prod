package com.zhisu.prod.integration;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("integration_entity_record")
public class IntegrationEntityRecord {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String entity;
    private String payload;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}