#!/usr/bin/env node
/**
 * Stage D-05 验收：员工工具协议 → 方向分支反馈 → 质量检查 → 审核工作台 → 任务审核
 * 用法：node tools/stage-d-pilot-tests.mjs（测试库；不触发外部模型，结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_EMPLOYEES = 'true';
process.env.JOB_RUNNER_PAUSED = 'true';
delete process.env.STUDIO_V2_DESIGN_BRIEF;
delete process.env.STUDIO_V2_EGRESS_GATEWAY;
delete process.env.STUDIO_V2_SKILL_GOVERNANCE;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const jobRunner = require('../backend/services/jobRunner');
const feedback = require('../backend/services/feedbackService');
const feedbackList = require('../backend/services/feedbackService');
const quality = require('../backend/services/qualityService');
const review = require('../backend/services/reviewService');
const USER = 'stage-d-pilot-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_tool_calls WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_feedback WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverables WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_directions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'D05 阶段 D 试点')", [USER]);
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'D05 任务单', 'approved')", [USER, p.insertId]);
    const outputA = { text: '任务书响应：面积满足；偏差：车位少 1 个；待确认：层高。', citations: [{ chunkId: 1, sourceId: 1 }] };
    const [i1] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 1, 'review', 'D05 校核任务 A', '校核任务书', 'review', 'none', ?)", [b.insertId, USER, JSON.stringify(outputA)]);
    const [i2] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 2, 'review', 'D05 校核任务 B', '校核任务书', 'review', 'none', ?)", [b.insertId, USER, JSON.stringify({ text: '' })]);
    const [dA] = await db.query("INSERT INTO kbit_directions (user_id, project_id, title, payload_json, status) VALUES (?, ?, '方向A', '{}', 'approved')", [USER, p.insertId]);
    const [dB] = await db.query("INSERT INTO kbit_directions (user_id, project_id, title, payload_json, status) VALUES (?, ?, '方向B', '{}', 'approved')", [USER, p.insertId]);
    const [runA] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, direction_id, output_json) VALUES (?, ?, ?, 1, 'succeeded', ?, ?)", [USER, p.insertId, i1.insertId, dA.insertId, JSON.stringify(outputA)]);
    const [runB] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, direction_id, output_json) VALUES (?, ?, ?, 1, 'succeeded', ?, ?)", [USER, p.insertId, i2.insertId, dB.insertId, JSON.stringify({ text: '' })]);

    // 员工工具协议
    const jobId = await jobRunner.createJob({
      userId: USER, type: 'chat', providerKey: 'local', model: 'local',
      input: { employeeKey: 'reviewer', skillKind: 'review', skillRole: 'review', messages: [{ role: 'user', content: '校核任务书' }], projectId: p.insertId }
    });
    const [toolRows] = await db.query("SELECT tool, status, employee_key, job_id FROM kbit_tool_calls WHERE user_id = ? AND status = 'requested'", [USER]);
    check('员工任务创建工具调用记录', toolRows.length === 1 && toolRows[0].tool === 'chat' && toolRows[0].employee_key === 'reviewer' && toolRows[0].job_id === jobId);
    let denied = null;
    try {
      await jobRunner.createJob({ userId: USER, type: 'image', providerKey: 'pollinations', model: 'pollinations/flux', input: { employeeKey: 'reviewer', prompt: 'x' } });
    } catch (err) { denied = err; }
    check('校核员越权生图被拒绝并记录', denied?.code === 'EMPLOYEE_TOOL_FORBIDDEN' && (await db.query("SELECT id FROM kbit_tool_calls WHERE user_id = ? AND status = 'rejected'", [USER]))[0].length === 1);

    // 方向分支与反馈
    const fbA = await feedback.addFeedback(USER, runA.insertId, { verdict: 'approve', comment: '方向A通过' });
    const fbB = await feedback.addFeedback(USER, runB.insertId, { verdict: 'reject', comment: '方向B需返工' });
    check('方向A/B运行与反馈分别保留', fbA.directionId === dA.insertId && fbB.directionId === dB.insertId && fbA.verdict === 'approve' && fbB.verdict === 'reject');
    const [runs] = await db.query('SELECT id, direction_id FROM kbit_task_runs WHERE task_id = ? AND user_id = ?', [i1.insertId, USER]);
    check('任务运行保留方向绑定', runs.length === 1 && Number(runs[0].direction_id) === dA.insertId);
    check('反馈按任务可查询', (await feedbackList.listFeedback(USER, i1.insertId)).length === 1 && (await feedbackList.listFeedback(USER, i2.insertId)).length === 1);

    // 质量检查
    const qA = await quality.checkTaskRun(USER, runA.insertId);
    const qB = await quality.checkTaskRun(USER, runB.insertId);
    check('有输出+引用+技能规则的任务质量通过', qA.passed === true && qA.checks.find((c) => c.key === 'skills')?.status === 'pass', JSON.stringify(qA.checks));
    check('空输出任务质量未通过', qB.passed === false && qB.checks.find((c) => c.key === 'output')?.status === 'fail');

    // 审核队列与任务决策
    const queue1 = await review.listReviewQueue(USER, p.insertId);
    check('审核队列包含待审核任务', queue1.tasks.length === 2);
    const ok1 = await review.decideTaskItem(USER, i1.insertId, { decision: 'approve', comment: '校核通过' });
    const no2 = await review.decideTaskItem(USER, i2.insertId, { decision: 'reject', comment: '补车位' });
    check('通过/退回写回任务状态', ok1.status === 'done' && ok1.reviewStatus === 'passed' && no2.status === 'todo' && no2.reviewStatus === 'rejected');
    const queue2 = await review.listReviewQueue(USER, p.insertId);
    check('审核后任务离开队列', queue2.tasks.length === 0);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage D-05（阶段 D 试点）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
