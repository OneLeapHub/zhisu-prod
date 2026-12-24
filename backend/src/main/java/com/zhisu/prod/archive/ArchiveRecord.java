package com.zhisu.prod.archive;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("archive_record")
public class ArchiveRecord {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String seg;
    private String bizId;
    private String name;
    private String category;
    private String status;
    private String payload;
    private Integer deleted;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}