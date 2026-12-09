-- ============================================
-- 任务可靠性：尝试次数（可重复执行，MySQL 5.7 兼容）
-- ============================================

SET @has_attempts := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_jobs' AND COLUMN_NAME = 'attempts'
);
SET @sql := IF(@has_attempts = 0,
  'ALTER TABLE `kbit_jobs` ADD COLUMN `attempts` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT ''已尝试次数''',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 便于按用户 + 状态查最近任务
SET @has_idx := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_jobs' AND INDEX_NAME = 'idx_job_user_status'
);
SET @sql := IF(@has_idx = 0,
  'ALTER TABLE `kbit_jobs` ADD INDEX `idx_job_user_status` (`user_id`, `status`, `created_at`)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
