/**
 * Stage B-04 migration：TaskRun 关联 job（幂等）
 * 用法：node scripts/migrate-b04.js [--dry-run]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

const DRY = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
const log = (...args) => console.log('[migrate-b04]', ...args);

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
    if (!(await columnExists('kbit_task_runs', 'job_id'))) {
      if (!DRY) await db.query('ALTER TABLE kbit_task_runs ADD COLUMN job_id VARCHAR(64) NULL AFTER status');
      log(`${DRY ? 'would add' : 'added'} column kbit_task_runs.job_id`);
    } else {
      log('column kbit_task_runs.job_id exists');
    }
    if (!(await indexExists('kbit_task_runs', 'idx_task_run_job'))) {
      if (!DRY) await db.query('ALTER TABLE kbit_task_runs ADD INDEX idx_task_run_job (job_id)');
      log(`${DRY ? 'would add' : 'added'} index kbit_task_runs.idx_task_run_job`);
    } else {
      log('index kbit_task_runs.idx_task_run_job exists');
    }
    if (!DRY) {
      await db.query(
        'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
        ['b04_001_task_run_job', 'B-04 task_runs.job_id for jobRunner linkage']
      );
    }
    log('done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-b04] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
