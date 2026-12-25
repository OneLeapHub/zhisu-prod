package com.zhisu.prod.integration;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 轻映射：identity_key（Hub 的 sub）与应用内角色的对应关系，不是本地账号/密码/会话表。
 */
@Data
@TableName("integration_identity")
public class IntegrationIdentity {
    @TableId(type = IdType.INPUT)
    private String identityKey;
    private String displayName;
    private String department;
    private String title;
    private String globalRole;
    private String localRole;
    private Integer standingDeveloper;
    private Integer standingGrant;
    private String status;
    private Integer active;
    private LocalDateTime lastLoginAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}