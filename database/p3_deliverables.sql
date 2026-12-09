-- ============================================
-- 交付物（任务项产物）
-- 可重复执行
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_deliverables` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `brief_id` BIGINT UNSIGNED DEFAULT NULL,
  `item_id` BIGINT UNSIGNED DEFAULT NULL,
  `title` VARCHAR(200) NOT NULL,
  `type` ENUM('pptx','html','zip') NOT NULL,
  `file_url` VARCHAR(1024) NOT NULL,
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `review_status` ENUM('none','passed','rejected') NOT NULL DEFAULT 'none',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_deliverable_user` (`user_id`, `created_at`),
  KEY `idx_deliverable_brief` (`brief_id`, `item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='交付物';
