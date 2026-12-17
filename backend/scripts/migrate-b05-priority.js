/**
 * Stage B-05 migration：job 优先级（幂等）
 * 用法：node scripts/migrate-b05-priority.js [--dry-run]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

const DRY = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
const log = (...args) => console.log('[migrate-b05-priority]', ...args);

async function columnExists(table, column) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
    [table, column]
  );
  return rows.length > 0;
}
async function indexExists(table, indexName) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    [table, indexName]
  );
  return rows.length > 0;
}

(async () => {
  try {
    log(`database = ${process.env.DB_DATABASE}${DRY ? ' (DRY RUN)' : ''}`);
    if (!(await columnExists('kbit_jobs', 'priority'))) {
      if (!DRY) await db.query('ALTER TABLE kbit_jobs ADD COLUMN priority INT NOT NULL DEFAULT 0 AFTER model');
      log(`${DRY ? 'would add' : 'added'} column kbit_jobs.priority`);
    } else {
      log('column kbit_jobs.priority exists');
    }
    if (!(await indexExists('kbit_jobs', 'idx_jobs_status_priority'))) {
      if (!DRY) await db.query('ALTER TABLE kbit_jobs ADD INDEX idx_jobs_status_priority (status, priority, created_at)');
      log(`${DRY ? 'would add' : 'added'} index kbit_jobs.idx_jobs_status_priority`);
    } else {
      log('index kbit_jobs.idx_jobs_status_priority exists');
    }
    if (!DRY) {
      await db.query(
        'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
        ['b05_002_job_priority', 'B-05 job priority for queue ordering']
      );
    }
    log('done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-b05-priority] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
