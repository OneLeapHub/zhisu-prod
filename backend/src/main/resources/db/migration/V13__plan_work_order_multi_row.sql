-- 可排产工单支持同一工单号多条注塑件明细：plan_wo_no 不做唯一约束，并记录对应工单明细行的 external_id
ALTER TABLE plan_work_order DROP INDEX plan_wo_no, ADD INDEX idx_plan_work_order_wo_no (plan_wo_no);
ALTER TABLE plan_work_order ADD COLUMN external_id VARCHAR(160) NULL COMMENT '对应金蝶工单明细行标识（work_order.external_id）' AFTER plan_wo_no, ADD INDEX idx_plan_work_order_external_id (external_id);