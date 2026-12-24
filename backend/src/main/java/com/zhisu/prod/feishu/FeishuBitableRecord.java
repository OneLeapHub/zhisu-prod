package com.zhisu.prod.feishu;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("feishu_bitable_record")
public class FeishuBitableRecord {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String appToken;
    private String tableId;
    private String recordId;
    private String fieldsJson;
    private LocalDateTime syncedAt;
}