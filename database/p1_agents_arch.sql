-- ============================================
-- Studio E8 数字员工岗位化：角色字段
-- 兼容 MySQL 5.7+；可重复执行（执行前查 information_schema）
-- 说明：
--   1. 只给 kbit_agents 增加 role_key，一句话说明「这个员工按哪个用途筛技能」
--   2. 8 个建筑岗位的种子数据在后端代码里（services/agentSeeds.js），
--      老用户下次打开员工列表时自动补齐，不需要在这里插数据
--   3. 不执行本文件也能跑：后端会按 agent_key 推导角色
-- ============================================

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_agents' AND COLUMN_NAME = 'role_key'
);
SET @ddl := IF(
  @has_col = 0,
  'ALTER TABLE `kbit_agents` ADD COLUMN `role_key` VARCHAR(32) DEFAULT NULL COMMENT ''岗位标识：coordinator/researcher/site/precedent/concept/visual/reviewer/editor''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 可选：把已有的建筑岗位员工补上 role_key（按 agent_key 前缀对应）
UPDATE `kbit_agents`
SET `role_key` = REPLACE(`agent_key`, 'arch_', '')
WHERE `agent_key` LIKE 'arch\_%' AND (`role_key` IS NULL OR `role_key` = '');

-- 自检
-- SELECT agent_key, role_key, name FROM kbit_agents WHERE agent_key LIKE 'arch\_%';
