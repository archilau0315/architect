#!/usr/bin/env node
/**
 * Stage D-03 测试：方向绑定校验、任务完成后的方向重跑放行、反馈记录与任务回写
 * 用法：node tools/stage-d-branch-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
delete process.env.STUDIO_V2_DESIGN_BRIEF;
delete process.env.STUDIO_V2_EGRESS_GATEWAY;
delete process.env.STUDIO_V2_EMPLOYEES;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const runs = require('../backend/services/taskRunService');
const feedback = require('../backend/services/feedbackService');
const USER = 'stage-d-branch-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_task_feedback WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_directions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p1] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'D03 项目A')", [USER]);
    const [p2] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'D03 项目B')", [USER]);
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'D03 任务单', 'approved')", [USER, p1.insertId]);
    const [it] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'slides', 'D03 任务', '生成方案', 'done', 'passed')", [b.insertId, USER]);
    const [d1] = await db.query("INSERT INTO kbit_directions (user_id, project_id, title, summary, payload_json, status) VALUES (?, ?, '方向A', 'A 摘要', '{}', 'approved')", [USER, p1.insertId]);
    const [d2] = await db.query("INSERT INTO kbit_directions (user_id, project_id, title, summary, payload_json, status) VALUES (?, ?, '方向B', 'B 摘要', '{}', 'approved')", [USER, p2.insertId]);

    let wrong = null;
    try { await runs.startTaskRun(USER, it.insertId, { directionId: d2.insertId }); } catch (err) { wrong = err; }
    check('跨项目方向被拒绝', wrong?.code === 'DIRECTION_NOT_FOUND');
    let doneBlocked = null;
    try { await runs.startTaskRun(USER, it.insertId); } catch (err) { doneBlocked = err; }
    check('已完成任务不带方向仍拒绝重跑', doneBlocked?.code === 'VERSION_CONFLICT');

    const [run] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, direction_id, provider, model) VALUES (?, ?, ?, 1, 'succeeded', ?, 'local', 'local')", [USER, p1.insertId, it.insertId, d1.insertId]);
    const fb = await feedback.addFeedback(USER, run.insertId, { verdict: 'approve', comment: '方向A可以深化' });
    check('反馈绑定方向与运行', fb.directionId === d1.insertId && fb.taskRunId === run.insertId && fb.verdict === 'approve');
    const [fbRows] = await db.query('SELECT task_id, direction_id, verdict, comment FROM kbit_task_feedback WHERE user_id = ?', [USER]);
    check('反馈写入 kbit_task_feedback', fbRows.length === 1 && Number(fbRows[0].task_id) === it.insertId && Number(fbRows[0].direction_id) === d1.insertId);
    const [itemRow] = await db.query('SELECT feedback_json FROM kbit_brief_items WHERE id = ?', [it.insertId]);
    const itemFeedback = typeof itemRow[0].feedback_json === 'string' ? JSON.parse(itemRow[0].feedback_json || '[]') : (itemRow[0].feedback_json || []);
    check('反馈回写到任务项 feedback_json', Array.isArray(itemFeedback) && itemFeedback.length === 1 && itemFeedback[0].verdict === 'approve');

    await feedback.addFeedback(USER, run.insertId, { verdict: 'reject', comment: '层高需要调整' });
    const list = await feedback.listFeedback(USER, it.insertId);
    check('按任务列出最新反馈', list.length === 2 && list[0].verdict === 'reject');
    let invalid = null;
    try { await feedback.addFeedback(USER, run.insertId, { verdict: 'maybe', comment: 'x' }); } catch (err) { invalid = err; }
    check('非法反馈结论被拒绝', invalid?.code === 'VALIDATION_FAILED');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage D-03（方向分支与反馈）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
