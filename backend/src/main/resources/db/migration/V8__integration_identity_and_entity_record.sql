-- 集成中心身份链路轻映射（不是账号体系：只保存 identity_key 与应用内角色的对应关系）
CREATE TABLE IF NOT EXISTS integration_identity (
    identity_key VARCHAR(191) NOT NULL,
    display_name VARCHAR(128) NULL,
    department VARCHAR(191) NULL,
    title VARCHAR(191) NULL,
    global_role VARCHAR(64) NULL,
    local_role VARCHAR(32) NULL,
    standing_developer TINYINT(1) NOT NULL DEFAULT 0,
    standing_grant TINYINT(1) NOT NULL DEFAULT 0,
    status VARCHAR(32) NULL,
    active TINYINT(1) NOT NULL DEFAULT 0,
    last_login_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (identity_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 集成中心必实接口的通用游标数据表（GET/POST /integrations/injection-statistics-mes/{entity}）
CREATE TABLE IF NOT EXISTS integration_entity_record (
    id BIGINT NOT NULL AUTO_INCREMENT,
    entity VARCHAR(100) NOT NULL,
    payload LONGTEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integration_entity_id (entity, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;