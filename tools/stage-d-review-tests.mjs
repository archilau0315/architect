#!/usr/bin/env node
/**
 * Stage D-04 测试：任务质量检查、项目交付质量检查、审核队列与任务通过/退回
 * 用法：node tools/stage-d-review-tests.mjs（测试库；结束后清理）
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
delete process.env.STUDIO_V2_SKILL_GOVERNANCE;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const quality = require('../backend/services/qualityService');
const review = require('../backend/services/reviewService');
const USER = 'stage-d-review-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_task_feedback WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverables WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverable_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'D04 审核项目')", [USER]);
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'D04 任务单', 'approved')", [USER, p.insertId]);
    const output = { text: '任务书响应：面积满足；偏差：车位少 1 个；待确认：层高。', citations: [{ chunkId: 1, sourceId: 1 }] };
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 1, 'review', 'D04 校核任务', '校核任务书', 'review', 'none', ?)", [b.insertId, USER, JSON.stringify(output)]);
    const [run] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, output_json) VALUES (?, ?, ?, 1, 'succeeded', ?)", [USER, p.insertId, item.insertId, JSON.stringify(output)]);

    const checkRun = await quality.checkTaskRun(USER, run.insertId);
    check('质量检查识别输出内容', checkRun.checks.find((c) => c.key === 'output')?.status === 'pass');
    check('质量检查执行技能规则校验', checkRun.checks.find((c) => c.key === 'skills')?.status === 'pass', JSON.stringify(checkRun.checks));
    check('质量检查记录引用情况', checkRun.checks.find((c) => c.key === 'citations')?.status === 'pass');
    check('无交付物为提醒而非失败', checkRun.checks.find((c) => c.key === 'deliverables')?.status === 'warn' && checkRun.passed === true);

    await db.query("UPDATE kbit_task_runs SET output_json = ? WHERE id = ?", [JSON.stringify({ text: '' }), run.insertId]);
    const badRun = await quality.checkTaskRun(USER, run.insertId);
    check('输出为空判为未通过', badRun.checks.find((c) => c.key === 'output')?.status === 'fail' && badRun.passed === false);

    const queue1 = await review.listReviewQueue(USER, p.insertId);
    check('审核队列列出待审核任务项', queue1.tasks.length === 1 && queue1.tasks[0].id === item.insertId);
    const approved = await review.decideTaskItem(USER, item.insertId, { decision: 'approve', comment: '校核通过' });
    check('审核通过写回任务状态', approved.status === 'done' && approved.reviewStatus === 'passed');
    const queue2 = await review.listReviewQueue(USER, p.insertId);
    check('通过后任务离开待审核队列', queue2.tasks.length === 0);
    const [itemRows] = await db.query('SELECT status, review_status, feedback_json FROM kbit_brief_items WHERE id = ?', [item.insertId]);
    const feedback = typeof itemRows[0].feedback_json === 'string' ? JSON.parse(itemRows[0].feedback_json || '[]') : (itemRows[0].feedback_json || []);
    check('审核意见写回任务反馈', itemRows[0].status === 'done' && itemRows[0].review_status === 'passed' && feedback.length === 1 && feedback[0].comment === '校核通过');

    await db.query("UPDATE kbit_brief_items SET status = 'review', review_status = 'none' WHERE id = ?", [item.insertId]);
    const rejected = await review.decideTaskItem(USER, item.insertId, { decision: 'reject', comment: '车位需补充' });
    check('审核退回写回任务状态', rejected.status === 'todo' && rejected.reviewStatus === 'rejected');

    const projectQuality = await quality.checkProjectDelivery(USER, p.insertId);
    check('项目交付质量检查可运行', Array.isArray(projectQuality.checks) && projectQuality.checks.some((c) => c.key === 'versions' && c.status === 'warn'));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage D-04（质量检查与审核）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
