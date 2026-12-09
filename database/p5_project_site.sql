-- ============================================
-- 项目：本地目录 + 地形图解读（可重复执行）
-- ============================================

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'root_path');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `root_path` VARCHAR(1024) DEFAULT NULL COMMENT ''项目本地目录（只读）''',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'site_analysis');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `site_analysis` MEDIUMTEXT DEFAULT NULL COMMENT ''地形图解读结果''',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_studio_projects' AND COLUMN_NAME = 'site_analysis_at');
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `kbit_studio_projects` ADD COLUMN `site_analysis_at` DATETIME DEFAULT NULL',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
