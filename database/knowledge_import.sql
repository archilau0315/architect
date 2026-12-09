-- ============================================
-- 本地目录导入：增量清单 + 图片资产（引用原路径）
-- 可重复执行
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_knowledge_import_files` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `path` VARCHAR(1024) NOT NULL,
  `kind` VARCHAR(16) NOT NULL DEFAULT 'file',
  `size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `mtime_ms` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `source_id` BIGINT UNSIGNED DEFAULT NULL,
  `status` ENUM('imported','skipped','failed') NOT NULL DEFAULT 'imported',
  `error` VARCHAR(500) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_import_path` (`user_id`, `path`(255)),
  KEY `idx_import_user` (`user_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='目录导入增量清单';

CREATE TABLE IF NOT EXISTS `kbit_knowledge_assets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `source_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '关联笔记来源',
  `path` VARCHAR(1024) NOT NULL COMMENT '原始绝对路径（只读引用）',
  `name` VARCHAR(255) NOT NULL,
  `mime` VARCHAR(120) DEFAULT NULL,
  `size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `caption` VARCHAR(500) DEFAULT NULL COMMENT '来自笔记标题/上下文',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_asset_path` (`user_id`, `path`(255)),
  KEY `idx_asset_source` (`source_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='知识图片资产（引用原路径）';
