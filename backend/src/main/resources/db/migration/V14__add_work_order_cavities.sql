-- 工单增加模穴数字段：优先取金蝶工单模穴数字段，金蝶未返回时允许在工单管理里手工维护
ALTER TABLE work_order ADD COLUMN cavities INT NULL COMMENT '模穴数' AFTER process;
-- 旧数据里的 1 是默认值并非真实穴数，清空为未知，避免误导；同步/手工维护后再回填
UPDATE plan_work_order SET cavities = NULL;
ALTER TABLE plan_work_order MODIFY COLUMN cavities INT NULL DEFAULT NULL;