-- ============================================
-- P1-A 视频任务台账
-- 说明：服务端记录每一次视频任务的身份、状态、结果与费用，
--       前端 localStorage 只保存界面偏好，不再承担任务事实来源。
-- 兼容：MySQL 5.7+（params_json / assets_json 用 LONGTEXT，避免 JSON 默认值限制）
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_video_tasks` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `task_id` CHAR(36) NOT NULL COMMENT '内部任务ID（UUID）',
  `user_id` VARCHAR(191) DEFAULT NULL COMMENT '用户ID或邮箱',
  `client_request_id` VARCHAR(64) DEFAULT NULL COMMENT '客户端请求ID，用于防重复提交',
  `upstream_task_id` VARCHAR(128) DEFAULT NULL COMMENT '上游任务ID',
  `project_id` BIGINT UNSIGNED DEFAULT NULL COMMENT 'P1-B 项目ID，可为空',
  `storyboard_id` BIGINT UNSIGNED DEFAULT NULL COMMENT 'P1-B 分镜ID，可为空',
  `conversation_message_id` VARCHAR(128) DEFAULT NULL COMMENT '对话消息关联ID',
  `model` VARCHAR(128) NOT NULL COMMENT '模型标识',
  `prompt` TEXT COMMENT '提示词',
  `params_json` LONGTEXT COMMENT '规范化参数JSON',
  `assets_json` LONGTEXT COMMENT '素材引用摘要JSON（不存Base64）',
  `status` ENUM('draft','submitting','queued','running','succeeded','failed','cancel_requested','cancelled') NOT NULL DEFAULT 'draft',
  `progress` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `error_code` VARCHAR(64) DEFAULT NULL,
  `error_message` VARCHAR(512) DEFAULT NULL,
  `retry_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `video_ref` VARCHAR(191) DEFAULT NULL,
  `result_url` TEXT,
  `cover_url` TEXT,
  `duration_seconds` INT DEFAULT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `estimated_cost` DECIMAL(12,4) NOT NULL DEFAULT 0,
  `actual_cost` DECIMAL(12,4) NOT NULL DEFAULT 0,
  `charged_cost` DECIMAL(12,4) NOT NULL DEFAULT 0,
  `settlement_status` ENUM('pending','settled','failed','skipped') NOT NULL DEFAULT 'pending',
  `usage_log_id` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `completed_at` DATETIME DEFAULT NULL,
  `state_version` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_video_task_id` (`task_id`),
  UNIQUE KEY `uk_video_upstream_task` (`upstream_task_id`),
  UNIQUE KEY `uk_video_client_request` (`user_id`, `client_request_id`),
  KEY `idx_video_user_status` (`user_id`, `status`),
  KEY `idx_video_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频任务台账（P1-A）';
