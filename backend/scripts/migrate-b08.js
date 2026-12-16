/**
 * Stage B-08 migration：历史交付物回填到 kbit_deliverable_versions（幂等）
 * 用法：node scripts/migrate-b08.js [--dry-run]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

const DRY = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
const log = (...args) => console.log('[migrate-b08]', ...args);

(async () => {
  try {
    log(`database = ${process.env.DB_DATABASE}${DRY ? ' (DRY RUN)' : ''}`);
    const [cols] = await db.query("SHOW TABLES LIKE 'kbit_deliverable_versions'");
    if (!cols.length) {
      throw new Error('kbit_deliverable_versions 表不存在，请先执行 migrate-b01');
    }
    if (!DRY) {
      const [result] = await db.query(
        `INSERT INTO kbit_deliverable_versions
           (user_id, project_id, task_plan_id, legacy_deliverable_id, title, formats_json, version, status, manifest_json, file_url, created_at)
         SELECT d.user_id, b.project_id, d.brief_id, d.id, d.title, JSON_ARRAY(d.type), d.version, 'draft',
                JSON_OBJECT('schema', 'delivery-manifest-v1', 'backfilled', true, 'deliverableId', d.id, 'type', d.type, 'version', d.version),
                d.file_url, d.created_at
           FROM kbit_deliverables d
           JOIN kbit_briefs b ON b.id = d.brief_id
          WHERE NOT EXISTS (
            SELECT 1 FROM kbit_deliverable_versions v WHERE v.legacy_deliverable_id = d.id
          )`
      );
      log(`backfilled deliverables: ${result.affectedRows} inserted`);
      await db.query(
        'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
        ['b08_001_deliverable_versions_backfill', 'B-08 backfill legacy deliverables into deliverable_versions']
      );
    } else {
      const [[count]] = await db.query(
        `SELECT COUNT(*) AS n FROM kbit_deliverables d
           JOIN kbit_briefs b ON b.id = d.brief_id
          WHERE NOT EXISTS (SELECT 1 FROM kbit_deliverable_versions v WHERE v.legacy_deliverable_id = d.id)`
      );
      log(`would backfill ${Number(count.n)} deliverables`);
    }
    log('done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-b08] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
