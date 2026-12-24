package com.zhisu.prod.sync;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("sync_log")
public class SyncLog {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String source;
    private String direction;
    private String status;
    private Integer totalCount;
    private Integer successCount;
    private String message;
    private LocalDateTime startedAt;
    private LocalDateTime finishedAt;
}