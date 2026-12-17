/**
 * RBAC-01 migration：项目成员表 + 回填现有项目 owner（幂等）
 * 用法：node scripts/migrate-rbac01.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS kbit_project_members (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        project_id BIGINT UNSIGNED NOT NULL,
        user_id VARCHAR(191) NOT NULL,
        role ENUM('owner','editor','reviewer','viewer') NOT NULL DEFAULT 'viewer',
        invited_by VARCHAR(191) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_project_member (project_id, user_id),
        KEY idx_project_member_user (user_id, project_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    const [backfill] = await db.query(
      "INSERT IGNORE INTO kbit_project_members (project_id, user_id, role, invited_by) SELECT id, user_id, 'owner', user_id FROM kbit_studio_projects"
    );
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['rbac_001_project_members', 'RBAC-01 project members and owner backfill']
    );
    console.log('[migrate-rbac01] done; backfilled', backfill.affectedRows);
    process.exit(0);
  } catch (err) {
    console.error('[migrate-rbac01] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
