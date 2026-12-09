-- ============================================
-- 项目：设计条件与总图（可重复执行，MySQL 5.7 兼容）
-- ============================================

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'design_conditions');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `design_conditions` TEXT COMMENT ''设计条件/甲方要求''',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'master_plan_url');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `master_plan_url` VARCHAR(1024) DEFAULT NULL',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'master_plan_name');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `master_plan_name` VARCHAR(255) DEFAULT NULL',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'master_plan_mime');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `master_plan_mime` VARCHAR(120) DEFAULT NULL',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
