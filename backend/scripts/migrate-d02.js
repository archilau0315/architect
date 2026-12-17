/**
 * D-02 migration：员工工具调用记录表（幂等）
 * 用法：node scripts/migrate-d02.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS kbit_tool_calls (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id VARCHAR(191) NOT NULL,
        project_id BIGINT UNSIGNED NULL,
        job_id VARCHAR(64) NULL,
        employee_key VARCHAR(64) NULL,
        tool VARCHAR(64) NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'requested',
        summary_json JSON NULL,
        error_code VARCHAR(64) NULL,
        error_message VARCHAR(500) NULL,
        started_at DATETIME NULL,
        finished_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_tool_calls_job (job_id),
        KEY idx_tool_calls_user (user_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['d02_001_tool_calls', 'D-02 employee tool call records']
    );
    console.log('[migrate-d02] done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-d02] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
