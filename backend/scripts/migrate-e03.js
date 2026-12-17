/**
 * E-03 migration：汇报装配版本表（幂等）
 * 用法：node scripts/migrate-e03.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS kbit_report_versions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id VARCHAR(191) NOT NULL,
        project_id BIGINT UNSIGNED NOT NULL,
        version INT UNSIGNED NOT NULL,
        title VARCHAR(200) NOT NULL,
        content_json JSON NULL,
        file_url VARCHAR(1024) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_report_version (project_id, version),
        KEY idx_report_user (user_id, project_id, version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['e03_001_report_versions', 'E-03 report assembly versions']
    );
    console.log('[migrate-e03] done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-e03] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
