#!/usr/bin/env node
/**
 * RBAC-03 测试（任务审核）：审批人分离、角色限制、工作台可见性
 * 用法：node tools/rbac-review-separation-tests.mjs（测试库；结束后清理）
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
const EMAILS = ['rbac3-owner@test.local', 'rbac3-editor@test.local', 'rbac3-reviewer@test.local', 'rbac3-viewer@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_task_feedback WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds]);
  }
  await db.query('DELETE FROM kbit_users WHERE email IN (?)', [EMAILS]);
}

async function createReviewItem(briefId, creator, title) {
  const [r] = await db.query(
    "INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', ?, '校核', 'review', 'none')",
    [briefId, creator, title]
  );
  return r.insertId;
}

(async () => {
  try {
    await cleanup();
    userIds = [];
    for (const email of EMAILS) {
      const [r] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', [email, email.split('@')[0], 'test']);
      userIds.push(String(r.insertId));
    }
    const [owner, editor, reviewer, viewer] = userIds;
    const created = await projects.create(owner, { name: 'RBAC3 审核测试' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });

    const [briefEditor] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, '编辑提交的任务单', 'approved')", [editor, projectId]);
    const [briefOwner] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'owner 自己的任务单', 'approved')", [owner, projectId]);
    const itemReviewer = await createReviewItem(briefEditor.insertId, editor, 'reviewer 审批测试');
    const itemSelf = await createReviewItem(briefOwner.insertId, owner, 'owner 自审测试');
    const itemOwnerApprove = await createReviewItem(briefEditor.insertId, editor, 'owner 审批 editor 提交');
    const itemViewer = await createReviewItem(briefEditor.insertId, editor, 'viewer 越权测试');
    const itemEditor = await createReviewItem(briefEditor.insertId, editor, 'editor 自审测试');

    process.env.STUDIO_V2_RBAC = 'true';
    const queueReviewer = await review.listReviewQueue(reviewer, projectId);
    const queueOwner = await review.listReviewQueue(owner, projectId);
    check('reviewer 工作台可见项目任务', queueReviewer.tasks.length >= 5);
    check('owner 工作台可见项目任务', queueOwner.tasks.length >= 5);

    const r1 = await review.decideTaskItem(reviewer, itemReviewer, { decision: 'approve', comment: 'reviewer 通过' });
    check('reviewer 可审批非本人提交', r1.status === 'done' && r1.reviewStatus === 'passed');
    let self = null;
    try { await review.decideTaskItem(owner, itemSelf, { decision: 'approve' }); } catch (err) { self = err; }
    check('owner 不能审批自己提交', self?.code === 'SELF_REVIEW_FORBIDDEN');
    const r2 = await review.decideTaskItem(owner, itemOwnerApprove, { decision: 'reject', comment: 'owner 退回' });
    check('owner 可退回 editor 提交', r2.status === 'todo' && r2.reviewStatus === 'rejected');
    let viewerDenied = null;
    try { await review.decideTaskItem(viewer, itemViewer, { decision: 'approve' }); } catch (err) { viewerDenied = err; }
    check('viewer 不能审批', viewerDenied?.code === 'RBAC_FORBIDDEN');
    let editorDenied = null;
    try { await review.decideTaskItem(editor, itemEditor, { decision: 'approve' }); } catch (err) { editorDenied = err; }
    check('editor 不能审批（含自己的提交）', ['RBAC_FORBIDDEN', 'SELF_REVIEW_FORBIDDEN'].includes(editorDenied?.code));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-03（审批人分离）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
