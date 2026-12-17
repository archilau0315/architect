#!/usr/bin/env node
/**
 * RBAC-02 补充：taskRuns 成员可见性（运行记录/依赖读取，viewer 不可写）
 * 用法：node tools/rbac-taskrun-member-tests.mjs（测试库；结束后清理）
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
const taskRuns = require('../backend/services/taskRunService');
const EMAILS = ['rbact-owner@test.local', 'rbact-editor@test.local', 'rbact-viewer@test.local', 'rbact-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_task_dependencies WHERE task_id IN (SELECT i.id FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?)', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC TaskRuns 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title) VALUES (?, ?, '运行记录任务单')", [owner, projectId]);
    const [task1] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction) VALUES (?, ?, 1, 'review', '任务一', '校核')", [brief.insertId, owner]);
    const [task2] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction) VALUES (?, ?, 2, 'review', '任务二', '校核')", [brief.insertId, owner]);
    const [run] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, provider, model) VALUES (?, ?, ?, 1, 'succeeded', 'test', 'm')", [owner, projectId, task1.insertId]);

    check('owner 可列出任务运行', (await taskRuns.listRuns(owner, task1.insertId)).length === 1);
    check('editor 可列出 owner 的运行记录', (await taskRuns.listRuns(editor, task1.insertId)).length === 1);
    check('viewer 可读运行详情', (await taskRuns.getRun(viewer, run.insertId)).id === run.insertId);
    let denied = null;
    try { await taskRuns.listRuns(outsider, task1.insertId); } catch (err) { denied = err; }
    check('非成员不能列出运行记录', denied?.code === 'NOT_FOUND');
    denied = null;
    try { await taskRuns.getRun(outsider, run.insertId); } catch (err) { denied = err; }
    check('非成员不能读运行详情', denied?.code === 'NOT_FOUND');
    denied = null;
    try { await taskRuns.cancelTaskRun(viewer, run.insertId); } catch (err) { denied = err; }
    check('viewer 不能取消运行', denied?.code === 'RBAC_FORBIDDEN');
    denied = null;
    try { await taskRuns.cancelTaskRun(outsider, run.insertId); } catch (err) { denied = err; }
    check('非成员取消运行被拒', denied?.code === 'NOT_FOUND');

    await taskRuns.addDependency(editor, task2.insertId, task1.insertId);
    check('editor 可添加依赖', (await taskRuns.listDependencies(viewer, task2.insertId)).length === 1);
    denied = null;
    try { await taskRuns.addDependency(viewer, task2.insertId, task1.insertId); } catch (err) { denied = err; }
    check('viewer 不能添加依赖', denied?.code === 'RBAC_FORBIDDEN');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（TaskRuns 成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
