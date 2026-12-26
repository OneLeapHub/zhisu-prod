-- 工单增加「生产车间」字段（来自金蝶工单 FWorkShopID.FName，多明细行时优先取注塑车间行）
ALTER TABLE work_order ADD COLUMN workshop VARCHAR(64) NULL COMMENT '生产车间' AFTER mold;
ALTER TABLE plan_work_order ADD COLUMN workshop VARCHAR(64) NULL COMMENT '生产车间' AFTER mold;