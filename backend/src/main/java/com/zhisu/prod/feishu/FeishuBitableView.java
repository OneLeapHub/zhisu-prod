package com.zhisu.prod.feishu;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("feishu_bitable_view")
public class FeishuBitableView {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String appToken;
    private String tableId;
    private String viewId;
    private String viewName;
    private String viewType;
    private Long recordCount;
    private LocalDateTime syncedAt;
}