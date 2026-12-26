-- work_order.order_no 不做唯一约束：去掉唯一索引，改为普通索引
ALTER TABLE work_order DROP INDEX order_no, ADD INDEX idx_work_order_order_no (order_no);