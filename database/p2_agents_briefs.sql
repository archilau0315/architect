-- ============================================
-- P2 数字员工 / 任务单 / 任务项（可重复执行）
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_agents` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `agent_key` VARCHAR(64) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `role` VARCHAR(120) NOT NULL,
  `system_prompt` MEDIUMTEXT NOT NULL,
  `provider_key` VARCHAR(64) DEFAULT NULL,
  `model_pref` VARCHAR(128) DEFAULT NULL,
  `capabilities_json` TEXT DEFAULT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_agent_key` (`user_id`, `agent_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='数字员工';

CREATE TABLE IF NOT EXISTS `kbit_briefs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `project_id` BIGINT UNSIGNED DEFAULT NULL,
  `title` VARCHAR(200) NOT NULL,
  `raw_input` MEDIUMTEXT DEFAULT NULL,
  `industry` VARCHAR(64) DEFAULT NULL,
  `deliverables_json` TEXT DEFAULT NULL,
  `constraints_json` TEXT DEFAULT NULL,
  `status` ENUM('draft','planned','running','review','done','cancelled') NOT NULL DEFAULT 'draft',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_brief_user` (`user_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务单';

CREATE TABLE IF NOT EXISTS `kbit_brief_items` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `brief_id` BIGINT UNSIGNED NOT NULL,
  `user_id` VARCHAR(191) NOT NULL,
  `seq` INT UNSIGNED NOT NULL DEFAULT 0,
  `kind` VARCHAR(32) NOT NULL DEFAULT 'task',
  `title` VARCHAR(200) NOT NULL,
  `instruction` MEDIUMTEXT DEFAULT NULL,
  `agent_id` BIGINT UNSIGNED DEFAULT NULL,
  `status` ENUM('todo','running','review','done','failed') NOT NULL DEFAULT 'todo',
  `review_status` ENUM('none','passed','rejected') NOT NULL DEFAULT 'none',
  `output_json` LONGTEXT DEFAULT NULL,
  `job_id` VARCHAR(36) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_item_brief` (`brief_id`, `seq`),
  KEY `idx_item_user` (`user_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务项';
