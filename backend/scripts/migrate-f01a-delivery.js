/**
 * F-01A-03 migration：交付版本增加 superseded 状态（幂等）
 * 用法：node scripts/migrate-f01a-delivery.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');

(async () => {
  try {
    const [cols] = await db.query("SHOW COLUMNS FROM kbit_deliverable_versions LIKE 'status'");
    const type = String(cols[0]?.Type || '');
    if (!type.includes('superseded')) {
      await db.query("ALTER TABLE kbit_deliverable_versions MODIFY status ENUM('draft','final','superseded') NOT NULL DEFAULT 'draft'");
    }
    await db.query(
      'INSERT IGNORE INTO kbit_schema_migrations (name, note) VALUES (?, ?)',
      ['f01a_002_delivery_superseded', 'F-01A-03 deliverable versions superseded status']
    );
    console.log('[migrate-f01a-delivery] done');
    process.exit(0);
  } catch (err) {
    console.error('[migrate-f01a-delivery] FAILED:', err.code || '', err.message);
    process.exit(1);
  }
})();
