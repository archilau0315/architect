/**
 * Stage B-01 migration runner (idempotent)
 * 用法：node scripts/migrate-b01.js [--dry-run]
 * 测试库：DB_DATABASE=kbitai0302_test_stageb node scripts/migrate-b01.js
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

const DRY = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
const SQL_FILE = path.join(__dirname, '..', '..', 'database', 'migrations', 'b01_001_core_domain.sql');

const log = (...args) => console.log('[migrate-b01]', ...args);

async function columnInfo(table, column) {
  const [rows] = await db.query(
    'SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  return rows[0] || null;
}

async function indexExists(table, indexName) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    [table, indexName]
  );
  return rows.length > 0;
}

async function ensureColumn(table, column, definition) {
  if (await columnInfo(table, column)) return false;
  if (!DRY) await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  log(`${DRY ? 'would add' : 'added'} column ${table}.${column}`);
  return true;
}

async function ensureIndex(table, indexName, columnsSql) {
  if (await indexExists(table, indexName)) return false;
  if (!DRY) await db.query(`ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (${columnsSql})`);
  log(`${DRY ? 'would add' : 'added'} index ${table}.${indexName}`);
  return true;
}

async function runDdlFile() {
  const sql = fs.readFileSync(SQL_FILE, 'utf8');
  const statements = sql
    .split(';')
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
  for (const stmt of statements) {
    if (DRY) {
      const m = stmt.match(/CREATE TABLE IF NOT EXISTS\s+(\w+)/i);
      if (m) log(`would ensure table ${m[1]}`);
      continue;
    }
    await db.query(stmt);
  }
  log(`DDL file processed (${statements.length} statements${DRY ? ', dry-run' : ''})`);
}

async function runAlters() {
  // 4.1 kbit_brief_items
  const statusInfo = await columnInfo('kbit_brief_items', 'status');
  if (statusInfo && !/queued/.test(statusInfo.COLUMN_TYPE || '')) {
    if (!DRY) {
      await db.query(
        "ALTER TABLE kbit_brief_items MODIFY COLUMN status ENUM('todo','queued','running','blocked','review','done','failed','cancelled') NOT NULL DEFAULT 'todo'"
      );
    }
    log(`${DRY ? 'would extend' : 'extended'} enum kbit_brief_items.status`);
  }
  await ensureColumn('kbit_brief_items', 'direction_id', 'BIGINT UNSIGNED NULL');
  await ensureColumn('kbit_brief_items', 'stale', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumn('kbit_brief_items', 'blocked_reason', 'VARCHAR(255) NULL');
  await ensureColumn('kbit_brief_items', 'idempotency_key', 'VARCHAR(128) NULL');
  await ensureIndex('kbit_brief_items', 'idx_item_direction', 'direction_id');
  await ensureIndex('kbit_brief_items', 'idx_item_plan_status', 'brief_id, status');

  // 4.2 kbit_briefs (TaskPlan)
  await ensureColumn('kbit_briefs', 'design_brief_version_id', 'BIGINT UNSIGNED NULL');
  await ensureIndex('kbit_briefs', 'idx_brief_design_version', 'design_brief_version_id');

  // 4.3 kbit_skill_runs
  await ensureColumn('kbit_skill_runs', 'task_run_id', 'BIGINT UNSIGNED NULL');
  await ensureIndex('kbit_skill_runs', 'idx_skillrun_run', 'task_run_id');

  // 4.4 kbit_project_media
  await ensureColumn('kbit_project_media', 'artifact_version_id', 'BIGINT UNSIGNED NULL');
  await ensureIndex('kbit_project_media', 'idx_media_artifact_version', 'artifact_version_id');
}

async function backfillMediaArtifacts() {
  if (DRY) {
    const [[count]] = await db.query('SELECT COUNT(*) AS n FROM kbit_project_media WHERE artifact_version_id IS NULL');
    log(`would backfill media -> artifacts: ${count.n} rows`);
    return { created: 0 };
  }
  const conn = await db.getConnection();
  let created = 0;
  try {
    const [rows] = await conn.query('SELECT * FROM kbit_project_media WHERE artifact_version_id IS NULL ORDER BY id ASC LIMIT 2000');
    for (const row of rows) {
      await conn.beginTransaction();
      try {
        const [again] = await conn.query('SELECT artifact_version_id FROM kbit_project_media WHERE id = ? FOR UPDATE', [row.id]);
        if (again[0]?.artifact_version_id) {
          await conn.commit();
          continue;
        }
        const kind = row.operation === 'video' ? 'video' : row.operation === 'audio' ? 'audio' : row.operation === 'text' ? 'text' : 'image';
        const title = String(row.prompt || `${row.operation || 'media'} #${row.id}`).slice(0, 200);
        const [artifactResult] = await conn.query(
          'INSERT INTO kbit_artifacts (user_id, project_id, kind, title, current_version) VALUES (?, ?, ?, ?, 1)',
          [row.user_id, row.project_id, kind, title]
        );
        const [versionResult] = await conn.query(
          'INSERT INTO kbit_artifact_versions (artifact_id, user_id, project_id, version, file_url, prompt, provider, metadata_json) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
          [artifactResult.insertId, row.user_id, row.project_id, row.url, row.prompt || null, row.provider || null, JSON.stringify({ legacyMediaId: row.id, operation: row.operation })]
        );
        await conn.query('UPDATE kbit_project_media SET artifact_version_id = ? WHERE id = ?', [versionResult.insertId, row.id]);
        await conn.commit();
        created += 1;
      } catch (err) {
        await conn.rollback();
        log(`backfill row ${row.id} failed: ${err.message}`);
      }
    }
  } finally {
    conn.release();
  }
  log(`backfilled media -> artifacts: ${created} created`);
  return { created };
}

async function recordMigration() {
  if (DRY) return;
  await db.query(
    'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
    ['b01_001_core_domain', 'stage B-01 core domain tables + task columns + media artifacts backfill']
  );
}

(async () => {
  try {
    log(`database = ${process.env.DB_DATABASE}${DRY ? ' (DRY RUN)' : ''}`);
    await runDdlFile();
    await runAlters();
    const result = await backfillMediaArtifacts();
    await recordMigration();
    log(`done (artifacts created: ${result.created}${DRY ? ', dry-run' : ''})`);
    process.exit(0);
  } catch (err) {
    console.error('[migrate-b01] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
