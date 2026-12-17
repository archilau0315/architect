#!/usr/bin/env node
/**
 * RBAC-02 补充：画布投影读取与画布命令（成员读、owner/editor 命令）
 * 用法：node tools/rbac-projection-member-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const projects = require('../backend/services/projectsService');
const rbac = require('../backend/services/rbacService');
const projection = require('../backend/services/canvasProjectionService');
const EMAILS = ['rbacp-owner@test.local', 'rbacp-editor@test.local', 'rbacp-viewer@test.local', 'rbacp-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_studio_documents WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_task_runs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_deliverable_versions WHERE project_id = ?', [projectId]);
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds]);
  }
  await db.query('DELETE FROM kbit_users WHERE email IN (?)', [EMAILS]);
}

(async () => {
  try {
    await cleanup();
    userIds = [];
    for (const email of EMAILS) {
      const [r] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', [email, email.split('@')[0], 'test']);
      userIds.push(String(r.insertId));
    }
    const [owner, editor, viewer, outsider] = userIds;
    const created = await projects.create(owner, { name: 'RBAC 投影项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });
    process.env.STUDIO_V2_RBAC = 'true';

    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title) VALUES (?, ?, '投影任务单')", [owner, projectId]);
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', '投影任务', '校核', 'review', 'none')", [brief.insertId, owner]);
    await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, provider, model) VALUES (?, ?, ?, 1, 'succeeded', 'test', 'm')", [owner, projectId, item.insertId]);
    await db.query("INSERT INTO kbit_deliverable_versions (user_id, project_id, title, formats_json, version, status, manifest_json, file_url) VALUES (?, ?, '投影交付', '[\"html\"]', 1, 'draft', '{}', '/api/upload/studio/proj.html')", [owner, projectId]);
    const shape = { id: 'shape:1', typeName: 'shape', type: 'studio-card', meta: {} };
    const [doc] = await db.query("INSERT INTO kbit_studio_documents (user_id, project_id, title, snapshot_json) VALUES (?, ?, '投影画布', ?)", [owner, projectId, JSON.stringify({ editor: { document: { store: { 'shape:1': shape } } } })]);

    const viewerProj = await projection.getProjection(viewer, projectId);
    check('viewer 可读项目投影任务', viewerProj.tasks.length === 1);
    check('viewer 可读项目投影运行', viewerProj.taskRuns.length === 1);
    check('viewer 可读项目投影交付', viewerProj.delivery?.versions?.length === 1);
    let denied = null;
    try { await projection.getProjection(outsider, projectId); } catch (err) { denied = err; }
    check('非成员不能读投影', denied?.code === 'PROJECT_NOT_FOUND');

    denied = null;
    try { await projection.applyCommand(viewer, projectId, { documentId: doc.insertId, command: 'delete_card', shapeId: 'shape:1' }); } catch (err) { denied = err; }
    check('viewer 不能执行画布命令', denied?.code === 'RBAC_FORBIDDEN');
    const attached = await projection.applyCommand(editor, projectId, { documentId: doc.insertId, command: 'attach_ref', shapeId: 'shape:1', refType: 'task', refId: item.insertId });
    check('editor 可引用 owner 创建的任务', attached.ok === true && attached.ref?.type === 'task');
    const [docAfter] = await db.query('SELECT version FROM kbit_studio_documents WHERE id = ?', [doc.insertId]);
    check('画布命令更新版本', Number(docAfter[0].version) >= 2);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（画布投影/命令）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
