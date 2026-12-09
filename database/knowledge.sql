-- ============================================
-- P1 知识层：来源 / 分块 / 技能（可重复执行）
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_knowledge_sources` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `project_id` BIGINT UNSIGNED DEFAULT NULL,
  `name` VARCHAR(255) NOT NULL,
  `kind` VARCHAR(32) NOT NULL DEFAULT 'file',
  `mime` VARCHAR(120) DEFAULT NULL,
  `size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `content_hash` CHAR(64) DEFAULT NULL,
  `status` ENUM('ready','failed') NOT NULL DEFAULT 'ready',
  `error` VARCHAR(500) DEFAULT NULL,
  `chunk_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_source_user` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='知识来源';

CREATE TABLE IF NOT EXISTS `kbit_knowledge_chunks` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_id` BIGINT UNSIGNED NOT NULL,
  `user_id` VARCHAR(191) NOT NULL,
  `seq` INT UNSIGNED NOT NULL DEFAULT 0,
  `content` MEDIUMTEXT NOT NULL,
  `tokens` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_chunk_source` (`source_id`, `seq`),
  KEY `idx_chunk_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='知识分块';

CREATE TABLE IF NOT EXISTS `kbit_knowledge_skills` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `project_id` BIGINT UNSIGNED DEFAULT NULL,
  `name` VARCHAR(200) NOT NULL,
  `kind` ENUM('style','checklist','template','fact') NOT NULL DEFAULT 'style',
  `content` MEDIUMTEXT NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_skill_user` (`user_id`, `enabled`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='知识技能';
