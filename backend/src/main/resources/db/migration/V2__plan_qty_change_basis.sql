ALTER TABLE plan_qty_change
  ADD COLUMN basis_type VARCHAR(32) NULL COMMENT '变更依据类型：通知人 / 群消息截图' AFTER remark,
  ADD COLUMN basis_text VARCHAR(255) NULL COMMENT '通知人姓名' AFTER basis_type,
  ADD COLUMN basis_img MEDIUMTEXT NULL COMMENT '群消息截图（压缩后的 dataURL）' AFTER basis_text;