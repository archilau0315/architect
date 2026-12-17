#!/usr/bin/env node
/**
 * RBAC-05 协同流程（服务级端到端）：editor 创建任务单/提交任务项 → reviewer 队列看到并审批 → viewer 只读
 * 用法：node tools/rbac-collab-flow-tests.mjs（测试库；结束后清理）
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
const review = require('../backend/services/reviewService');
const EMAILS = ['rbacc-owner@test.local', 'rbacc-editor@test.local', 'rbacc-reviewer@test.local', 'rbacc-viewer@test.local', 'rbacc-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_briefs WHERE project_id = ?', [projectId]);
    const [items] = await db.query('SELECT i.id FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    for (const it of items) await db.query('DELETE FROM kbit_reviews WHERE target_type = ? AND target_id = ?', ['task_item', it.id]);
    await db.query('DELETE FROM kbit_reviews WHERE project_id = ?', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC 协同流程项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    const brief = await briefs.createBrief(editor, { title: '协同提交任务单', projectId });
    const [itemRow] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', '协同校核任务', '校核', 'todo', 'none')", [brief.id, editor]);
    const itemId = itemRow.insertId;
    await briefs.updateItem(editor, itemId, { status: 'review' });
    check('editor 可提交任务项进入审核', true);

    const queue = await review.listReviewQueue(reviewer, projectId);
    const queued = queue.tasks.find((t) => t.id === itemId);
    check('reviewer 审核队列看到 editor 提交', Boolean(queued));
    check('审核队列带提交人信息', queued?.submitter === 'rbacc-editor');

    let denied = null;
    try { await review.decideTaskItem(viewer, itemId, { decision: 'approve' }); } catch (err) { denied = err; }
    check('viewer 不能审批', denied?.code === 'RBAC_FORBIDDEN');
    const approved = await review.decideTaskItem(reviewer, itemId, { decision: 'approve', comment: '协同验收通过' });
    check('reviewer 审批通过', approved.status === 'done' && approved.reviewStatus === 'passed');

    const viewerDetail = await briefs.getBrief(viewer, brief.id);
    const finalItem = viewerDetail.items.find((i) => i.id === itemId);
    check('viewer 可读最终任务项', finalItem?.status === 'done' && finalItem?.reviewStatus === 'passed');
    denied = null;
    try { await briefs.updateItem(editor, itemId, { status: 'review' }); } catch (err) { denied = err; }
    check('已完成任务项不可回退状态', denied?.code === 'VERSION_CONFLICT');
    const outsiderQueue = await review.listReviewQueue(outsider, projectId);
    check('非成员审核队列为空', outsiderQueue.tasks.length === 0);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-05（协同流程）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
