#!/usr/bin/env node
/**
 * F-01A-03 测试：交付版本按 kind+格式保留最新、旧版本 superseded；重建交付（stub createFromItem）
 * 用法：node tools/f01a-delivery-select-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_RBAC = 'false';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
let userId = ''; let otherId = ''; let projectId = null;

async function cleanup() {
  if (projectId) {
    await db.query('DELETE FROM kbit_deliverable_versions WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_deliverables WHERE user_id = ?', [userId]);
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userId) await db.query('DELETE FROM kbit_users WHERE id = ?', [userId]);
  if (otherId) await db.query('DELETE FROM kbit_users WHERE id = ?', [otherId]);
}

const maint = require('../backend/services/deliveryMaintenanceService');
const deliverableService = require('../backend/services/deliverableService');

(async () => {
  try {
    await cleanup();
    const [u] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01a-deliv@test.local', 'f01a-deliv', 'x']);
    const [o] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01a-deliv-other@test.local', 'other', 'x']);
    userId = String(u.insertId); otherId = String(o.insertId);
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'F01A 交付整理项目')", [userId]);
    projectId = p.insertId;
    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title) VALUES (?, ?, 'F01A 交付任务单')", [userId, projectId]);
    const [outline] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 1, 'outline', '提案大纲', '生成大纲', 'review', 'passed', ?)", [brief.insertId, userId, JSON.stringify({ text: '## 提案大纲\n1. 封面\n2. 场地' })]);
    const [page] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 2, 'page', '项目落地页', '生成页面', 'review', 'passed', ?)", [brief.insertId, userId, JSON.stringify({ text: '<html><body><h1>Landing</h1></body></html>' })]);
    const [d1] = await db.query("INSERT INTO kbit_deliverables (user_id, brief_id, item_id, title, type, file_url, version) VALUES (?, ?, ?, '提案大纲', 'pptx', '/api/upload/studio/old-outline.pptx', 1)", [userId, brief.insertId, outline.insertId]);
    const [d2] = await db.query("INSERT INTO kbit_deliverables (user_id, brief_id, item_id, title, type, file_url, version) VALUES (?, ?, ?, '项目落地页', 'html', '/api/upload/studio/old-page.html', 1)", [userId, brief.insertId, page.insertId]);
    await db.query("INSERT INTO kbit_deliverable_versions (user_id, project_id, task_plan_id, legacy_deliverable_id, title, formats_json, version, status, manifest_json, file_url) VALUES (?, ?, ?, ?, '提案大纲', '[\"pptx\"]', 1, 'final', '{}', '/old.pptx'), (?, ?, ?, ?, '提案大纲', '[\"pptx\"]', 2, 'draft', '{}', '/new.pptx'), (?, ?, ?, ?, '项目落地页', '[\"html\"]', 1, 'final', '{}', '/old.html'), (?, ?, ?, ?, '项目落地页', '[\"html\"]', 2, 'final', '{}', '/new.html')", [userId, projectId, brief.insertId, d1.insertId, userId, projectId, brief.insertId, d1.insertId, userId, projectId, brief.insertId, d2.insertId, userId, projectId, brief.insertId, d2.insertId]);

    const before = await maint.getCurrentVersions(userId, projectId);
    check('当前交付按 kind+格式分组', before.groupCount === 2 && before.current.length === 2);
    check('每组当前版本为最新 id', before.current.some((v) => v.title === '提案大纲' && v.version === 2 && v.status === 'draft') && before.current.some((v) => v.title === '项目落地页' && v.version === 2));
    let denied = null;
    try { await maint.getCurrentVersions(otherId, projectId); } catch (err) { denied = err; }
    check('非 owner 不能读交付整理', denied?.code === 'PROJECT_NOT_FOUND');

    const selected = await maint.selectCurrentVersions(userId, projectId);
    const [oldRows] = await db.query("SELECT id, status FROM kbit_deliverable_versions WHERE project_id = ? ORDER BY id", [projectId]);
    check('select 将旧版本标记 superseded', selected.markedSuperseded === 2 && oldRows.filter((r) => r.status === 'superseded').length === 2);
    check('当前版本保持原状态', oldRows.filter((r) => r.status !== 'superseded').length === 2);

    // stub 重建：插入新的交付版本（更高 id）
    deliverableService.createFromItem = async (uid, itemId, type) => {
      const [it] = await db.query('SELECT title, brief_id FROM kbit_brief_items WHERE id = ?', [itemId]);
      const [d] = await db.query('INSERT INTO kbit_deliverables (user_id, brief_id, item_id, title, type, file_url, version) VALUES (?, ?, ?, ?, ?, ?, 2)', [uid, it[0].brief_id, itemId, it[0].title, type, `/api/upload/studio/regenerated.${type}`]);
      const formats = type === 'pptx' ? '["pptx"]' : '["html"]';
      const [v] = await db.query("INSERT INTO kbit_deliverable_versions (user_id, project_id, task_plan_id, legacy_deliverable_id, title, formats_json, version, status, manifest_json, file_url) VALUES (?, ?, ?, ?, ?, ?, 3, 'draft', '{}', ?)", [uid, projectId, it[0].brief_id, d.insertId, it[0].title, formats, `/api/upload/studio/regenerated.${type}`]);
      return { id: d.insertId, title: it[0].title, type, fileUrl: `/api/upload/studio/regenerated.${type}`, version: 3 };
    };
    const regen = await maint.regenerateDeliverables(userId, projectId, { types: ['pptx', 'html'] });
    check('重建 2 个交付物且无错误', regen.created.length === 2 && regen.errors.length === 0, JSON.stringify(regen.errors));
    check('重建后当前版本为新交付', regen.current.length === 2 && regen.current.every((v) => v.version === 3 && v.status === 'draft'));
    const [drafts] = await db.query("SELECT COUNT(*) n FROM kbit_deliverable_versions WHERE project_id = ? AND status = 'draft'", [projectId]);
    check('前一版当前版本已被 superseded（仅新版本 draft）', Number(drafts[0].n) === 2);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nF-01A-03（交付版本整理）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
