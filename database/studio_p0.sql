-- ============================================
-- Studio P0 基础表（统一画布数字工作室 · 纯 BYOK）
-- 兼容 MySQL 5.7+；可重复执行（IF NOT EXISTS / ON DUPLICATE KEY）
-- 说明：本阶段只新增表，不修改任何既有表
-- ============================================

-- 厂商注册表：内置厂商 + 用户自定义（OpenAI 兼容 Base URL）
CREATE TABLE IF NOT EXISTS `kbit_provider_registry` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `provider_key` VARCHAR(64) NOT NULL COMMENT '厂商唯一标识，如 openai / openrouter / custom_xxx',
  `name` VARCHAR(100) NOT NULL COMMENT '展示名称',
  `protocol` ENUM('openai','google','anthropic') NOT NULL DEFAULT 'openai' COMMENT '协议适配器类型',
  `base_url` VARCHAR(512) DEFAULT NULL COMMENT '接口基础地址',
  `is_builtin` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1=内置厂商，0=用户自定义',
  `owner_user_id` VARCHAR(191) DEFAULT NULL COMMENT '自定义厂商归属用户，内置为 NULL',
  `meta_json` LONGTEXT COMMENT '扩展信息（自定义模型清单、额外请求头等）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_provider_key` (`provider_key`),
  KEY `idx_provider_owner` (`owner_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Studio 厂商注册表（P0）';

-- 用户密钥：AES-256-GCM 加密存储，永不返回明文
CREATE TABLE IF NOT EXISTS `kbit_user_api_keys` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL COMMENT '用户ID或邮箱',
  `provider_key` VARCHAR(64) NOT NULL COMMENT '对应厂商标识',
  `label` VARCHAR(100) DEFAULT NULL COMMENT '用户备注',
  `key_cipher` TEXT NOT NULL COMMENT '密文',
  `key_iv` VARCHAR(64) NOT NULL COMMENT '初始化向量',
  `key_tag` VARCHAR(64) NOT NULL COMMENT '认证标签',
  `key_hint` VARCHAR(32) DEFAULT NULL COMMENT '掩码提示，如 sk-****abcd',
  `status` ENUM('unchecked','active','invalid') NOT NULL DEFAULT 'unchecked',
  `last_checked_at` DATETIME DEFAULT NULL,
  `last_error` VARCHAR(500) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_provider` (`user_id`, `provider_key`),
  KEY `idx_key_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Studio 用户自带密钥（P0）';

-- 项目空间：画布、知识、素材的隔离容器
CREATE TABLE IF NOT EXISTS `kbit_studio_projects` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `description` TEXT,
  `template_key` VARCHAR(64) DEFAULT NULL COMMENT '行业模板标识，P4 使用',
  `status` ENUM('active','archived') NOT NULL DEFAULT 'active',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_studio_project_user` (`user_id`, `status`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Studio 项目空间（P0）';

-- 画布快照：节点 + 连线 + 视口，业务真相来源
CREATE TABLE IF NOT EXISTS `kbit_studio_documents` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `project_id` BIGINT UNSIGNED DEFAULT NULL,
  `title` VARCHAR(200) NOT NULL DEFAULT '未命名画布',
  `snapshot_json` LONGTEXT COMMENT '画布快照（节点/连线/视口）',
  `thumb_url` VARCHAR(1024) DEFAULT NULL,
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_studio_doc_user` (`user_id`, `updated_at`),
  KEY `idx_studio_doc_project` (`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Studio 画布快照（P0）';

-- 统一任务协议：chat / image / video / ppt / html
CREATE TABLE IF NOT EXISTS `kbit_jobs` (
  `job_id` VARCHAR(36) NOT NULL COMMENT '任务ID（UUID）',
  `user_id` VARCHAR(191) NOT NULL,
  `type` VARCHAR(20) NOT NULL COMMENT 'chat|image|video|ppt|html',
  `provider_key` VARCHAR(64) DEFAULT NULL,
  `model` VARCHAR(128) DEFAULT NULL,
  `status` ENUM('queued','running','succeeded','failed','cancelled') NOT NULL DEFAULT 'queued',
  `progress` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0-100',
  `input_json` LONGTEXT COMMENT '输入参数（含 key_id，不含明文密钥）',
  `output_json` LONGTEXT COMMENT '产出结果',
  `cost_json` LONGTEXT COMMENT '用量与费用估算（BYOK 仅记录用量）',
  `error_code` VARCHAR(64) DEFAULT NULL,
  `error_message` VARCHAR(500) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `started_at` DATETIME DEFAULT NULL,
  `finished_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`job_id`),
  KEY `idx_job_user` (`user_id`, `created_at`),
  KEY `idx_job_status` (`status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Studio 统一任务（P0）';

-- ============================================
-- 内置厂商种子数据
-- ============================================
INSERT INTO `kbit_provider_registry` (`provider_key`, `name`, `protocol`, `base_url`, `is_builtin`, `meta_json`)
VALUES
  ('openai',     'OpenAI',        'openai',    'https://api.openai.com/v1',               1, NULL),
  ('openrouter', 'OpenRouter',    'openai',    'https://openrouter.ai/api/v1',            1, NULL),
  ('google',     'Google Gemini', 'google',    'https://generativelanguage.googleapis.com/v1beta', 1, NULL),
  ('anthropic',  'Anthropic',     'anthropic', 'https://api.anthropic.com/v1',            1, NULL),
  ('deepseek',   'DeepSeek',      'openai',    'https://api.deepseek.com/v1',             1, NULL),
  ('moonshot',   'Moonshot',      'openai',    'https://api.moonshot.cn/v1',              1, NULL),
  ('zhipu',      '智谱 GLM',      'openai',    'https://open.bigmodel.cn/api/paas/v4',    1, NULL),
  ('siliconflow','硅基流动',       'openai',    'https://api.siliconflow.cn/v1',           1, NULL)
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `protocol` = VALUES(`protocol`),
  `base_url` = VALUES(`base_url`),
  `is_builtin` = VALUES(`is_builtin`);
