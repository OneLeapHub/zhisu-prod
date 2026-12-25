CREATE TABLE IF NOT EXISTS feishu_bitable_view (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  app_token VARCHAR(128) NOT NULL,
  table_id VARCHAR(128) NOT NULL,
  view_id VARCHAR(128) NOT NULL,
  view_name VARCHAR(255) NOT NULL DEFAULT '',
  view_type VARCHAR(64) NOT NULL DEFAULT '',
  record_count BIGINT NOT NULL DEFAULT 0,
  synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_feishu_view (app_token, table_id, view_id),
  KEY idx_feishu_view_table (table_id, synced_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS feishu_bitable_view_record (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  app_token VARCHAR(128) NOT NULL,
  table_id VARCHAR(128) NOT NULL,
  view_id VARCHAR(128) NOT NULL,
  record_id VARCHAR(128) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_feishu_view_record (app_token, table_id, view_id, record_id),
  KEY idx_feishu_view_record_record (app_token, table_id, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;