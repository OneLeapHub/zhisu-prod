-- 同一工单多行明细的模具编号合并后可能超过 64 个字符，放宽三张表的模具号字段长度
ALTER TABLE work_order MODIFY COLUMN mold VARCHAR(500);
ALTER TABLE plan_work_order MODIFY COLUMN mold VARCHAR(500);
ALTER TABLE plan_item MODIFY COLUMN mold VARCHAR(500);