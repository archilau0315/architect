/**
 * E-01 migration：风格/案例素材标签表（幂等）
 * 用法：node scripts/migrate-e01.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS kbit_asset_tags (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id VARCHAR(191) NOT NULL,
        project_id BIGINT UNSIGNED NULL,
        asset_type VARCHAR(32) NOT NULL,
        asset_id BIGINT UNSIGNED NOT NULL,
        tag_group ENUM('style','space','material','scene') NOT NULL,
        tag VARCHAR(100) NOT NULL,
        source ENUM('human','inferred') NOT NULL DEFAULT 'human',
        license VARCHAR(200) NULL,
        note VARCHAR(500) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_asset_tag (user_id, asset_type, asset_id, tag_group, tag),
        KEY idx_asset_tag_search (user_id, tag_group, tag),
        KEY idx_asset_tag_asset (asset_type, asset_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['e01_001_asset_tags', 'E-01 asset style tags']
    );
    console.log('[migrate-e01] done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-e01] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
