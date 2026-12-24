CREATE TABLE IF NOT EXISTS feishu_bitable_record (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  app_token VARCHAR(128) NOT NULL,
  table_id VARCHAR(128) NOT NULL,
  record_id VARCHAR(128) NOT NULL,
  fields_json MEDIUMTEXT NOT NULL,
  synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_feishu_record (app_token, table_id, record_id),
  KEY idx_feishu_table (table_id, synced_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;