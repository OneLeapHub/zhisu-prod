ALTER TABLE work_order
  ADD COLUMN plan_remark VARCHAR(500) NULL COMMENT '计划备注' AFTER remark;