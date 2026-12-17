/**
 * Stage C-01 migration：kbit_knowledge_sources.grant_id（幂等）
 * 用法：node scripts/migrate-c01.js [--dry-run]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

const DRY = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
const log = (...args) => console.log('[migrate-c01]', ...args);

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
    if (!(await columnExists('kbit_knowledge_sources', 'grant_id'))) {
      if (!DRY) await db.query('ALTER TABLE kbit_knowledge_sources ADD COLUMN grant_id BIGINT UNSIGNED NULL AFTER project_id');
      log(`${DRY ? 'would add' : 'added'} column kbit_knowledge_sources.grant_id`);
    } else {
      log('column kbit_knowledge_sources.grant_id exists');
    }
    if (!(await indexExists('kbit_knowledge_sources', 'idx_source_grant'))) {
      if (!DRY) await db.query('ALTER TABLE kbit_knowledge_sources ADD INDEX idx_source_grant (grant_id)');
      log(`${DRY ? 'would add' : 'added'} index kbit_knowledge_sources.idx_source_grant`);
    } else {
      log('index kbit_knowledge_sources.idx_source_grant exists');
    }
    if (!DRY) {
      await db.query(
        'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
        ['c01_001_source_grant_link', 'C-01 link knowledge sources to read-only source grants']
      );
    }
    log('done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-c01] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
