#!/usr/bin/env node
/**
 * RBAC-05 综合试点（服务层）：成员可见性、editor 编辑、reviewer 审批、自审禁止、viewer/非成员限制
 * 用法：node tools/rbac-pilot-tests.mjs（测试库；结束后清理）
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
const review = require('../backend/services/reviewService');
const EMAILS = ['rbac5-owner@test.local', 'rbac5-editor@test.local', 'rbac5-reviewer@test.local', 'rbac5-viewer@test.local', 'rbac5-outsider@test.local'];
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
    const [owner, editor, reviewer, viewer, outsider] = userIds;
    const created = await projects.create(owner, { name: 'RBAC5 双用户试点' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    const editorProject = await projects.get(editor, projectId);
    check('editor 可见项目', editorProject.id === projectId);
    check('外包/非成员不可见', !(await projects.list(outsider)).some((p) => p.id === projectId));
    await projects.update(editor, projectId, { description: 'editor 编辑试点' });
    check('editor 可编辑项目', (await projects.get(owner, projectId)).description === 'editor 编辑试点');

    const [briefEditor] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, '编辑提交的任务单', 'approved')", [editor, projectId]);
    const [briefOwner] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'owner 自审任务单', 'approved')", [owner, projectId]);
    const [itemEditorRow] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', 'editor 提交任务', '校核', 'review', 'none')", [briefEditor.insertId, editor]);
    const [itemOwnerRow] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', 'owner 自审任务', '校核', 'review', 'none')", [briefOwner.insertId, owner]);
    const itemEditor = itemEditorRow.insertId;
    const itemOwner = itemOwnerRow.insertId;

    const reviewerQueue = await review.listReviewQueue(reviewer, projectId);
    check('reviewer 能看到项目待审任务', reviewerQueue.tasks.length === 2);
    check('审核队列返回提交人', reviewerQueue.tasks.every((t) => Boolean(t.submitter)));
    const approved = await review.decideTaskItem(reviewer, itemEditor, { decision: 'approve', comment: 'reviewer 通过' });
    check('reviewer 可审批 editor 提交', approved.status === 'done' && approved.reviewStatus === 'passed');
    let self = null;
    try { await review.decideTaskItem(owner, itemOwner, { decision: 'approve' }); } catch (err) { self = err; }
    check('owner 不能自审', self?.code === 'SELF_REVIEW_FORBIDDEN');
    let viewerEdit = null;
    try { await projects.update(viewer, projectId, { description: 'viewer 越权' }); } catch (err) { viewerEdit = err; }
    check('viewer 不能编辑项目', viewerEdit?.code === 'RBAC_FORBIDDEN');
    let viewerReview = null;
    try { await review.decideTaskItem(viewer, itemOwner, { decision: 'approve' }); } catch (err) { viewerReview = err; }
    check('viewer 不能审批', viewerReview?.code === 'RBAC_FORBIDDEN');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-05（双用户试点）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
