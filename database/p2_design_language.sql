-- ============================================
-- Studio E6 设计语言库
-- 兼容 MySQL 5.7+；可重复执行（执行前查 information_schema）
-- 说明：
--   1. 一张 kbit_design_languages 表存公司级（project_id 为 NULL）与项目级语言
--   2. 四类字段分开存 JSON：材质与构造 / 色彩体系 / 表达习惯 / 规范约束（含负向清单）
--   3. 项目级语言用 parent_id 指向公司语言，只填要覆写的字段，其余继承
--   4. 技能表 kind 增加 design_language，让设计语言能以技能形式出现在既有技能列表里
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_design_languages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL,
  `project_id` BIGINT UNSIGNED DEFAULT NULL COMMENT 'NULL 表示公司级语言',
  `name` VARCHAR(120) NOT NULL,
  `scope` ENUM('company','project') NOT NULL DEFAULT 'company',
  `parent_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '项目分支继承的公司语言 ID',
  `materials_json` TEXT NULL COMMENT '材质与构造：常用材料/构造做法/节点习惯',
  `palette_json` TEXT NULL COMMENT '色彩体系：主色/辅色/黑白灰比例/用色规则',
  `expression_json` TEXT NULL COMMENT '表达习惯：构图/光线/镜头/图面密度',
  `constraints_json` TEXT NULL COMMENT '规范约束：必须出现 must / 禁止出现 never',
  `rules_json` TEXT NULL COMMENT '验收清单规则，形态与技能 rules 一致',
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dl_user` (`user_id`, `enabled`),
  KEY `idx_dl_project` (`project_id`, `enabled`),
  KEY `idx_dl_parent` (`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='设计语言库：可继承的风格规则包';

-- 老库可能没有 parent_id / rules_json（先建表后加列的场景），逐列补齐
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_design_languages' AND COLUMN_NAME = 'parent_id'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_design_languages` ADD COLUMN `parent_id` BIGINT UNSIGNED DEFAULT NULL COMMENT ''项目分支继承的公司语言 ID''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_design_languages' AND COLUMN_NAME = 'rules_json'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_design_languages` ADD COLUMN `rules_json` TEXT NULL COMMENT ''验收清单规则''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 技能表 kind 增加 design_language（ENUM 变更可重复执行）
SET @has_kind := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_knowledge_skills'
    AND COLUMN_NAME = 'kind' AND COLUMN_TYPE LIKE '%design_language%'
);
SET @ddl := IF(
  @has_kind = 0,
  'ALTER TABLE `kbit_knowledge_skills` MODIFY COLUMN `kind` ENUM(''style'',''checklist'',''template'',''fact'',''design_language'') NOT NULL DEFAULT ''style''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 自检：应看到 kbit_design_languages 与两列
-- SHOW COLUMNS FROM `kbit_design_languages`;
-- SHOW COLUMNS FROM `kbit_knowledge_skills` LIKE 'kind';
