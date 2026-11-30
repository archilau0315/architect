-- ============================================
-- P1-B 项目 / 分镜 / 可复用资产
-- 说明：服务端持久化创作项目、分镜与资产引用，
--       前端只保存界面偏好；资产只存存储引用，不存 Base64。
-- 兼容：MySQL 5.7+（JSON 类字段用 LONGTEXT，避免默认值限制）
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_video_projects` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL COMMENT '用户ID或邮箱',
  `name` VARCHAR(200) NOT NULL COMMENT '项目名称',
  `outline` TEXT COMMENT '创作主题或脚本大纲',
  `style` VARCHAR(200) DEFAULT NULL COMMENT '整体风格',
  `spec_json` LONGTEXT COMMENT '输出规格JSON（分辨率/比例/时长等）',
  `status` ENUM('active','archived') NOT NULL DEFAULT 'active',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_video_project_user` (`user_id`, `status`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频创作项目（P1-B）';

CREATE TABLE IF NOT EXISTS `kbit_video_scenes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `project_id` BIGINT UNSIGNED NOT NULL COMMENT '所属项目ID',
  `user_id` VARCHAR(191) NOT NULL COMMENT '用户ID或邮箱',
  `order_index` INT NOT NULL DEFAULT 0 COMMENT '镜头顺序',
  `title` VARCHAR(200) DEFAULT NULL COMMENT '镜头标题',
  `shot_note` TEXT COMMENT '镜头说明',
  `prompt` TEXT COMMENT '提示词',
  `model` VARCHAR(128) DEFAULT NULL COMMENT '模型标识',
  `params_json` LONGTEXT COMMENT '模型与参数JSON',
  `estimated_cost` DECIMAL(12,4) NOT NULL DEFAULT 0 COMMENT '预计费用',
  `actual_cost` DECIMAL(12,4) NOT NULL DEFAULT 0 COMMENT '实际费用',
  `status` ENUM('draft','ready','queued','generating','succeeded','failed','cancelled') NOT NULL DEFAULT 'draft',
  `review_status` ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `task_id` VARCHAR(36) DEFAULT NULL COMMENT '关联视频任务ID',
  `cover_url` TEXT,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_video_scene_project` (`project_id`, `order_index`),
  KEY `idx_video_scene_user` (`user_id`, `status`),
  KEY `idx_video_scene_task` (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频分镜（P1-B）';

CREATE TABLE IF NOT EXISTS `kbit_video_assets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL COMMENT '用户ID或邮箱',
  `project_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '归属项目ID，NULL 表示用户级资产',
  `asset_type` ENUM('scene','character','style','reference_image','logo') NOT NULL DEFAULT 'reference_image',
  `name` VARCHAR(200) NOT NULL,
  `storage_ref` VARCHAR(2048) NOT NULL COMMENT '文件或存储引用（禁止 Base64）',
  `mime_type` VARCHAR(100) DEFAULT NULL,
  `size_bytes` BIGINT UNSIGNED DEFAULT NULL,
  `meta_json` LONGTEXT,
  `source` VARCHAR(100) DEFAULT NULL COMMENT '来源',
  `deleted_at` DATETIME DEFAULT NULL COMMENT '软删除时间，保留引用可追踪性',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_video_asset_user` (`user_id`, `deleted_at`, `asset_type`),
  KEY `idx_video_asset_project` (`project_id`, `deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='可复用资产（P1-B）';

CREATE TABLE IF NOT EXISTS `kbit_video_scene_assets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `scene_id` BIGINT UNSIGNED NOT NULL,
  `asset_id` BIGINT UNSIGNED NOT NULL,
  `user_id` VARCHAR(191) NOT NULL,
  `role` VARCHAR(50) NOT NULL DEFAULT 'reference' COMMENT '引用角色：reference/character/scene/style',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_video_scene_asset` (`scene_id`, `asset_id`, `role`),
  KEY `idx_video_scene_asset_asset` (`asset_id`),
  KEY `idx_video_scene_asset_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='分镜引用资产关系（P1-B）';
