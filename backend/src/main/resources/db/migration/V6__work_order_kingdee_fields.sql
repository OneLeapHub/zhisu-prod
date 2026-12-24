ALTER TABLE work_order
  ADD COLUMN source VARCHAR(32) NULL DEFAULT 'LOCAL' COMMENT '来源：LOCAL/KINGDEE',
  ADD COLUMN external_id VARCHAR(160) NULL COMMENT '外部系统唯一标识（金蝶 FID:FRowId）',
  ADD UNIQUE KEY uk_work_order_external_id (external_id);