#!/usr/bin/env node
/**
 * RBAC-02 补充：任务运行授权（startItem/runAll）——不调用真实模型（stub chooseProvider）
 * 用法：node tools/rbac-run-authorization-tests.mjs（测试库；结束后清理）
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
// Stub modelPicker so startItem stops at NO_MODEL (no external call)
const picker = require.resolve('../backend/services/modelPicker');
const realPicker = require(picker);
require.cache[picker].exports = { ...realPicker, chooseProvider: async () => null };
const briefs = require('../backend/services/briefService');
const taskRuns = require('../backend/services/taskRunService');
const EMAILS = ['rbacrun-owner@test.local', 'rbacrun-editor@test.local', 'rbacrun-viewer@test.local', 'rbacrun-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_task_runs WHERE project_id = ?', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC Run 授权项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });
    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title) VALUES (?, ?, '运行授权任务单')", [owner, projectId]);
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'custom', '运行授权任务', '请输出方案风险清单。', 'todo', 'none')", [brief.insertId, owner]);
    process.env.STUDIO_V2_RBAC = 'true';

    let err = null;
    try { await briefs.startItem(editor, item.insertId); } catch (e) { err = e; }
    check('editor 通过运行授权并到达模型选择', err?.code === 'NO_MODEL');
    err = null;
    try { await briefs.startItem(viewer, item.insertId); } catch (e) { err = e; }
    check('viewer 不能运行任务', err?.code === 'RBAC_FORBIDDEN');
    err = null;
    try { await briefs.startItem(outsider, item.insertId); } catch (e) { err = e; }
    check('非成员不能运行任务', err?.code === 'RBAC_FORBIDDEN');
    err = null;
    try { await briefs.runAll(viewer, brief.insertId); } catch (e) { err = e; }
    check('viewer 不能一键运行任务单', err?.code === 'RBAC_FORBIDDEN');
    let runAllError = null;
    let result = null;
    try { result = await briefs.runAll(editor, brief.insertId); } catch (e) { runAllError = e; }
    check('editor 可进入一键运行流程（无模型时逐项失败而非越权）', !runAllError && Array.isArray(result?.results));
    err = null;
    try { await taskRuns.startTaskRun(editor, item.insertId, { idempotencyKey: 'rbacrun-editor' }); } catch (e) { err = e; }
    check('editor 通过 startTaskRun 授权并到达模型选择', err?.code === 'NO_MODEL');
    const [itemAfter] = await db.query('SELECT status FROM kbit_brief_items WHERE id = ?', [item.insertId]);
    check('editor 运行失败时同步更新 owner 任务项状态', itemAfter[0].status === 'failed');
    err = null;
    try { await taskRuns.startTaskRun(viewer, item.insertId, { idempotencyKey: 'rbacrun-viewer' }); } catch (e) { err = e; }
    check('viewer 不能 startTaskRun', err?.code === 'RBAC_FORBIDDEN');
    err = null;
    try { await taskRuns.startTaskRun(outsider, item.insertId, { idempotencyKey: 'rbacrun-outsider' }); } catch (e) { err = e; }
    check('非成员不能 startTaskRun', err?.code === 'NOT_FOUND');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（任务运行授权）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
