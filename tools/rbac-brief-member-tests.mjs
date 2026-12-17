#!/usr/bin/env node
/**
 * RBAC-02 补充：briefs 服务层成员可见性（owner 创建的任务单 editor/viewer 可读；editor 可建/改）
 * 用法：node tools/rbac-brief-member-tests.mjs（测试库；结束后清理）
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
const briefs = require('../backend/services/briefService');
const EMAILS = ['rbacb-owner@test.local', 'rbacb-editor@test.local', 'rbacb-viewer@test.local', 'rbacb-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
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
    const created = await projects.create(owner, { name: 'RBAC Briefs 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    const ownerBrief = await briefs.createBrief(owner, { title: 'owner 的任务单', projectId });
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', '校核任务', '校核', 'todo', 'none')", [ownerBrief.id, owner]);

    const editorList = await briefs.listBriefs(editor);
    check('editor 列表可见 owner 创建的任务单', editorList.some((b) => b.id === ownerBrief.id));
    const viewerDetail = await briefs.getBrief(viewer, ownerBrief.id);
    check('viewer 可读任务单与 owner 的任务项', viewerDetail.items.length === 1 && viewerDetail.items[0].id === item.insertId);
    const editorBrief = await briefs.createBrief(editor, { title: 'editor 的任务单', projectId });
    const viewerList = await briefs.listBriefs(viewer);
    check('editor 可在项目中创建任务单且 viewer 可见', Boolean(editorBrief.id) && viewerList.some((b) => b.id === editorBrief.id));
    let denied = null;
    try { await briefs.createBrief(viewer, { title: 'viewer 越权', projectId }); } catch (err) { denied = err; }
    check('viewer 不能创建任务单', denied?.code === 'RBAC_FORBIDDEN');
    denied = null;
    try { await briefs.getBrief(outsider, ownerBrief.id); } catch (err) { denied = err; }
    check('非成员不能读取任务单', denied?.code === 'BRIEF_NOT_FOUND');

    await briefs.updateItem(editor, item.insertId, { status: 'review' });
    const [after] = await db.query('SELECT status FROM kbit_brief_items WHERE id = ?', [item.insertId]);
    check('editor 可修改 owner 创建的任务项', after[0].status === 'review');
    denied = null;
    try { await briefs.updateItem(viewer, item.insertId, { status: 'review' }); } catch (err) { denied = err; }
    check('viewer 不能修改任务项', denied?.code === 'RBAC_FORBIDDEN');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（Briefs 成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
