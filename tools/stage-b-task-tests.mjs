#!/usr/bin/env node
/**
 * Stage B-04 测试：TaskRun 状态机、依赖阻塞/循环、幂等、取消保护、stale 标记
 * 用法：node tools/stage-b-task-tests.mjs（强制测试库，临时数据结束时清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const designBrief = require('../backend/services/designBriefService');
const directions = require('../backend/services/directionService');
const taskRuns = require('../backend/services/taskRunService');
const staleService = require('../backend/services/staleService');

const USER = 'stageb-task-user';
let projectId = null;
const jobIds = [];

async function cleanup() {
  for (const jobId of jobIds) await db.query('DELETE FROM kbit_jobs WHERE job_id = ?', [jobId]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_dependencies WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_directions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  const [briefs] = await db.query('SELECT id FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  for (const row of briefs) await db.query('DELETE FROM kbit_design_brief_versions WHERE brief_id = ?', [row.id]);
  await db.query('DELETE FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

async function makeTask(title, kind = 'slides') {
  const [[plan]] = await db.query("SELECT id FROM kbit_briefs WHERE user_id = ? AND project_id = ? LIMIT 1", [USER, projectId]);
  const [item] = await db.query(
    "INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 99, ?, ?, ?, 'todo', 'none')",
    [plan.id, USER, kind, title, '测试指令']
  );
  return item.insertId;
}

(async () => {
  try {
    await cleanup();
    const [inserted] = await db.query(
      'INSERT INTO kbit_studio_projects (user_id, name, design_conditions, site_analysis, site_params) VALUES (?, ?, ?, ?, ?)',
      [USER, 'B04 任务测试项目', '建筑面积 420 平方米，三层，6间卧室，5个卫生间，双车位，地块 18m × 25m，用地面积 450 平方米', '场地平整。', JSON.stringify({})]
    );
    projectId = inserted.insertId;
    await designBrief.createDraft(USER, projectId);
    const briefState = await designBrief.confirmBrief(USER, (await designBrief.getBriefState(USER, projectId)).brief.id);
    await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'B04 测试任务单', 'none')", [USER, projectId]);
    await directions.generateDirections(USER, projectId);

    // G2 门禁（新 TaskRun API）
    const gateTask = await makeTask('G2 门禁任务');
    process.env.STUDIO_V2_DESIGN_BRIEF = 'true';
    let gateErr = null;
    try { await taskRuns.startTaskRun(USER, gateTask, { providerKey: 'local', model: 'local' }); } catch (err) { gateErr = err; }
    delete process.env.STUDIO_V2_DESIGN_BRIEF;
    check('G1 通过但未 G2 时 TaskRun 被拦截', gateErr?.code === 'GATE_PENDING' && gateErr?.details?.gate === 'g2');

    const dirState = await directions.listState(USER, projectId);
    await directions.selectDirection(USER, dirState.directions[0].id);

    // 依赖：阻塞 / 循环 / 解除
    const upstream = await makeTask('上游任务');
    const downstream = await makeTask('下游任务');
    const deps = await taskRuns.addDependency(USER, downstream, upstream);
    check('添加依赖', deps.length === 1 && deps[0].taskId === upstream && deps[0].status === 'todo');
    let cycleBlocked = false;
    try { await taskRuns.addDependency(USER, upstream, downstream); } catch (err) { cycleBlocked = err.code === 'VALIDATION_FAILED'; }
    check('依赖成环被拒绝', cycleBlocked === true);
    let selfBlocked = false;
    try { await taskRuns.addDependency(USER, downstream, downstream); } catch (err) { selfBlocked = err.code === 'VALIDATION_FAILED'; }
    check('任务不能依赖自己', selfBlocked === true);

    const blocked = await taskRuns.startTaskRun(USER, downstream, { providerKey: 'local', model: 'local' });
    check('依赖未完成时生成 blocked run', blocked.blocked === true && blocked.run.status === 'blocked' && blocked.run.errorCode === 'DEPENDENCY_PENDING');
    const [blockedItem] = await db.query('SELECT status, blocked_reason FROM kbit_brief_items WHERE id = ?', [downstream]);
    check('依赖未完成时任务状态为 blocked', blockedItem[0].status === 'blocked' && /等待依赖/.test(blockedItem[0].blocked_reason || ''));
    await db.query("UPDATE kbit_brief_items SET status = 'done' WHERE id = ?", [upstream]);
    const unblockedRuns = await taskRuns.listDependencies(USER, downstream);
    check('上游完成后依赖显示 done', unblockedRuns[0].status === 'done');
    await taskRuns.removeDependency(USER, downstream, upstream);
    check('解除依赖', (await taskRuns.listDependencies(USER, downstream)).length === 0);

    // 同步任务成功 + 幂等 + 重试=新 run
    const syncTask = await makeTask('同步任务');
    const run = await taskRuns.startTaskRun(USER, syncTask, { providerKey: 'local', model: 'local', idempotencyKey: 'idem-1' });
    check('启动同步任务生成 succeeded run', run.run.status === 'succeeded' && run.run.runNo === 1);
    check('run 记录输入快照', Boolean(run.run.output) && run.run.provider === 'local');
    const dup = await taskRuns.startTaskRun(USER, syncTask, { providerKey: 'local', model: 'local', idempotencyKey: 'idem-1' });
    check('相同幂等键返回同一 run', dup.idempotent === true && dup.run.id === run.run.id);
    const second = await taskRuns.startTaskRun(USER, syncTask, { providerKey: 'local', model: 'local' });
    check('重试生成新 run_no', second.run.id !== run.run.id && second.run.runNo === 2);
    await db.query("UPDATE kbit_brief_items SET status = 'done' WHERE id = ?", [syncTask]);
    let doneBlocked = false;
    try { await taskRuns.startTaskRun(USER, syncTask, {}); } catch (err) { doneBlocked = err.code === 'VERSION_CONFLICT'; }
    check('已完成任务默认不可重跑', doneBlocked === true);

    // 取消：运行中可取消；已完成 run 不受影响
    const cancelTask = await makeTask('取消任务');
    const jobId = 'stageb-task-job-cancel';
    jobIds.push(jobId);
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json) VALUES (?, ?, 'chat', 'local', 'local', 'running', 10, '{}')", [jobId, USER]);
    const [runInsert] = await db.query(
      "INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, job_id, provider, model) VALUES (?, ?, ?, 1, 'running', ?, 'local', 'local')",
      [USER, projectId, cancelTask, jobId]
    );
    await db.query("UPDATE kbit_brief_items SET status = 'running', job_id = ? WHERE id = ?", [jobId, cancelTask]);
    const cancelled = await taskRuns.cancelTaskRun(USER, runInsert.insertId);
    check('运行中 run 可取消', cancelled.status === 'cancelled');
    const [jobRow] = await db.query('SELECT status FROM kbit_jobs WHERE job_id = ?', [jobId]);
    const [cancelItem] = await db.query('SELECT status FROM kbit_brief_items WHERE id = ?', [cancelTask]);
    check('取消同步到 job 与任务状态', jobRow[0].status === 'cancelled' && cancelItem[0].status === 'cancelled');
    let recancel = false;
    try { await taskRuns.cancelTaskRun(USER, runInsert.insertId); } catch (err) { recancel = err.code === 'VERSION_CONFLICT'; }
    check('已结束 run 不可再次取消', recancel === true);

    await db.query("UPDATE kbit_brief_items SET status = 'review' WHERE id = ?", [syncTask]);
    let completedCancel = false;
    try { await taskRuns.cancelTaskRun(USER, run.run.id); } catch (err) { completedCancel = err.code === 'VERSION_CONFLICT'; }
    const [doneItem] = await db.query('SELECT status FROM kbit_brief_items WHERE id = ?', [syncTask]);
    check('取消不会误改已完成 run/任务', completedCancel === true && doneItem[0].status === 'review');

    // 上游变更 stale
    const affected = await staleService.markProjectTasksStale(USER, projectId, 'test_upstream_changed');
    check('上游变更标记任务 stale', affected > 0);
    const [staleRows] = await db.query('SELECT COUNT(*) AS n FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ? AND b.project_id = ? AND i.stale = 1', [USER, projectId]);
    check('stale 字段已持久化', Number(staleRows[0].n) > 0);
    const runsAfter = await taskRuns.listRuns(USER, syncTask);
    check('运行历史保留（按 run_no 倒序）', runsAfter.length === 2 && runsAfter[0].runNo === 2 && runsAfter[1].runNo === 1);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-04：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
