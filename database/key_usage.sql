-- ============================================
-- API Key 用量监控与报警（不做计费）
-- 可重复执行；只新增表，不改既有表
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_key_usage_daily` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `key_id` BIGINT UNSIGNED NOT NULL,
  `provider_key` VARCHAR(64) NOT NULL,
  `day` DATE NOT NULL,
  `requests` INT UNSIGNED NOT NULL DEFAULT 0,
  `errors` INT UNSIGNED NOT NULL DEFAULT 0,
  `input_tokens` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `output_tokens` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `latency_ms` INT UNSIGNED NOT NULL DEFAULT 0,
  `last_used_at` DATETIME DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_usage_key_day` (`key_id`, `day`),
  KEY `idx_usage_user` (`user_id`, `day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Key 每日用量';

CREATE TABLE IF NOT EXISTS `kbit_key_limits` (
  `key_id` BIGINT UNSIGNED NOT NULL,
  `user_id` VARCHAR(191) NOT NULL,
  `daily_tokens` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `daily_requests` INT UNSIGNED NOT NULL DEFAULT 0,
  `error_rate_pct` TINYINT UNSIGNED NOT NULL DEFAULT 20,
  `alerts_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`key_id`),
  KEY `idx_limits_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Key 告警阈值';

CREATE TABLE IF NOT EXISTS `kbit_key_alerts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `key_id` BIGINT UNSIGNED NOT NULL,
  `provider_key` VARCHAR(64) NOT NULL,
  `level` ENUM('warn','critical') NOT NULL,
  `kind` VARCHAR(40) NOT NULL COMMENT 'tokens_80/tokens_100/requests_80/requests_100/error_rate',
  `message` VARCHAR(500) NOT NULL,
  `day` DATE NOT NULL,
  `acknowledged` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_alert_dedupe` (`key_id`, `kind`, `day`),
  KEY `idx_alert_user` (`user_id`, `acknowledged`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Key 告警记录';
