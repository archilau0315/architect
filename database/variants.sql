-- ============================================
-- Studio E4 方案分支与对比：变体树字段
-- 兼容 MySQL 5.7+；可重复执行（执行前查 information_schema）
-- 说明：
--   1. 本文件只给 kbit_jobs 增加两列 + 一个索引，不改动既有字段与数据
--   2. 方案文档里的 parent_asset_id，在本项目里「资产」就是任务产物，
--      因此列名用 parent_job_id，存的是父任务的 job_id
--   3. 老代码不写这两列时为 NULL，行为与升级前一致
-- ============================================

-- 变体组 ID：同一方案的不同方向 / 不同轮次归为一组
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_jobs' AND COLUMN_NAME = 'variant_group_id'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_jobs` ADD COLUMN `variant_group_id` VARCHAR(36) DEFAULT NULL COMMENT ''变体组ID：同组任务可互相对比''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 父任务 ID：从第几版分叉出来的，NULL 表示组内第一版
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_jobs' AND COLUMN_NAME = 'parent_job_id'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_jobs` ADD COLUMN `parent_job_id` VARCHAR(36) DEFAULT NULL COMMENT ''父任务ID：从该版本再分叉''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 组内按时间取变体
SET @has_idx := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_jobs' AND INDEX_NAME = 'idx_job_variant'
);
SET @ddl := IF(
  @has_idx = 0,
  'ALTER TABLE `kbit_jobs` ADD KEY `idx_job_variant` (`variant_group_id`, `created_at`)',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 自检：应看到 variant_group_id / parent_job_id 两列
-- SHOW COLUMNS FROM `kbit_jobs` LIKE '%job_id';
