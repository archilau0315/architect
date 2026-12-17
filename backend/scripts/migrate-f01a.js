/**
 * F-01A-01 migration：任务链批量执行记录（幂等）
 * 用法：node scripts/migrate-f01a.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS kbit_run_batches (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id VARCHAR(191) NOT NULL,
        brief_id BIGINT UNSIGNED NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'queued',
        total_count INT NOT NULL DEFAULT 0,
        processed_count INT NOT NULL DEFAULT 0,
        done_count INT NOT NULL DEFAULT 0,
        failed_count INT NOT NULL DEFAULT 0,
        skipped_count INT NOT NULL DEFAULT 0,
        max_tasks INT NOT NULL DEFAULT 0,
        max_tokens INT NOT NULL DEFAULT 0,
        total_tokens BIGINT NOT NULL DEFAULT 0,
        cancel_requested TINYINT NOT NULL DEFAULT 0,
        current_item_id BIGINT UNSIGNED NULL,
        current_run_id BIGINT UNSIGNED NULL,
        results_json JSON NULL,
        error_message VARCHAR(500) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        started_at DATETIME NULL,
        finished_at DATETIME NULL,
        PRIMARY KEY (id),
        KEY idx_run_batch_brief (brief_id, status),
        KEY idx_run_batch_user (user_id, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['f01a_001_run_batches', 'F-01A batch task-chain runs']
    );
    console.log('[migrate-f01a] done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-f01a] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
