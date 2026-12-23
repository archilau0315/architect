-- ============================================
-- Studio E1 参考资产层
-- 兼容 MySQL 5.7+；可重复执行（执行前查 information_schema）
-- 说明：
--   1. 一张 kbit_reference_assets 表存"可命名、可复用的参考图"
--   2. role 决定投递角色：structure 结构 / composition 构图 / subject 主体
--      / style 风格 / material 材质 / environment 环境
--   3. project_id 为 NULL 表示跨项目通用参考图；单项目参考集上限 9 张（服务层限制）
--   4. source 记录来源：manual 手工 / job 任务产物 / knowledge 知识库 / canvas 画布
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_reference_assets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `project_id` BIGINT UNSIGNED DEFAULT NULL COMMENT 'NULL 表示跨项目通用参考',
  `url` VARCHAR(1000) NOT NULL COMMENT '参考图地址（站内路径或外链）',
  `role` VARCHAR(24) NOT NULL DEFAULT 'style' COMMENT 'structure/composition/subject/style/material/environment',
  `label` VARCHAR(120) NOT NULL DEFAULT '' COMMENT '给设计师看的名字',
  `source` VARCHAR(40) NOT NULL DEFAULT 'manual' COMMENT 'manual/job/knowledge/canvas',
  `source_job_id` VARCHAR(64) DEFAULT NULL COMMENT '来自哪个任务产物',
  `design_language_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '可选：绑定设计语言库（E6）',
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ra_user` (`user_id`, `enabled`),
  KEY `idx_ra_project` (`project_id`, `enabled`),
  KEY `idx_ra_role` (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='项目级参考资产：可命名复用的参考图';

-- 老库可能已有半张表（先建后加列的场景），逐列补齐
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_reference_assets' AND COLUMN_NAME = 'source_job_id'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_reference_assets` ADD COLUMN `source_job_id` VARCHAR(64) DEFAULT NULL COMMENT ''来自哪个任务产物''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_reference_assets' AND COLUMN_NAME = 'design_language_id'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_reference_assets` ADD COLUMN `design_language_id` BIGINT UNSIGNED DEFAULT NULL COMMENT ''可选：绑定设计语言库''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 自检：应看到 kbit_reference_assets 与本脚本涉及的全部列
-- SHOW COLUMNS FROM `kbit_reference_assets`;
