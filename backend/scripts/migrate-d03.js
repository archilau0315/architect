/**
 * D-03 migration：任务反馈表 + 任务项反馈字段（幂等）
 * 用法：node scripts/migrate-d03.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

async function columnExists(table, column) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
    [table, column]
  );
  return rows.length > 0;
}

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS kbit_task_feedback (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id VARCHAR(191) NOT NULL,
        project_id BIGINT UNSIGNED NULL,
        task_id BIGINT UNSIGNED NULL,
        task_run_id BIGINT UNSIGNED NULL,
        direction_id BIGINT UNSIGNED NULL,
        verdict ENUM('note','approve','reject') NOT NULL DEFAULT 'note',
        comment TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_task_feedback_task (task_id, created_at),
        KEY idx_task_feedback_run (task_run_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    if (!(await columnExists('kbit_brief_items', 'feedback_json'))) {
      await db.query('ALTER TABLE kbit_brief_items ADD COLUMN feedback_json JSON NULL AFTER output_json');
    }
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['d03_001_task_feedback', 'D-03 direction branch runs and task feedback writeback']
    );
    console.log('[migrate-d03] done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-d03] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
