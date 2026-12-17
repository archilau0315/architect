#!/usr/bin/env node
/**
 * F-01A-01 测试：批量执行器（本地生成兜底，不调真实模型）
 * 覆盖：完整执行/进度/结果、maxTasks 限制、取消、权限
 * 用法：node tools/f01a-run-batch-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_RBAC = 'false';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
let userId = ''; let otherId = ''; let briefIds = [];

async function cleanup() {
  if (briefIds.length) {
    await db.query('DELETE FROM kbit_run_batches WHERE brief_id IN (?)', [briefIds]);
    await db.query('DELETE FROM kbit_task_runs WHERE project_id = 0 AND task_id IN (SELECT id FROM kbit_brief_items WHERE brief_id IN (?))', [briefIds]).catch(() => {});
    await db.query('DELETE i FROM kbit_brief_items i WHERE i.brief_id IN (?)', [briefIds]);
    await db.query('DELETE FROM kbit_briefs WHERE id IN (?)', [briefIds]);
  }
  if (userId) {
    await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_users WHERE id = ?', [userId]);
  }
  if (otherId) await db.query('DELETE FROM kbit_users WHERE id = ?', [otherId]);
}

async function waitBatch(uid, batchId, timeoutMs = 30000) {
  const t0 = Date.now();
  let b = null;
  while (Date.now() - t0 < timeoutMs) {
    b = await batchService.getBatch(uid, batchId);
    if (['completed', 'completed_with_failures', 'cancelled', 'stopped_limit', 'failed'].includes(b.status)) return b;
    await new Promise((r) => setTimeout(r, 250));
  }
  return b;
}

const batchService = (() => {
  const picker = require.resolve('../backend/services/modelPicker');
  const real = require(picker);
  require.cache[picker].exports = { ...real, chooseProvider: async () => null };
  return require('../backend/services/batchService');
})();

(async () => {
  try {
    await cleanup();
    await db.query("DELETE FROM kbit_users WHERE email IN ('f01a-batch@test.local','f01a-other@test.local')");
    const [u] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01a-batch@test.local', 'f01a-batch', 'x']);
    const [o] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01a-other@test.local', 'f01a-other', 'x']);
    userId = String(u.insertId); otherId = String(o.insertId);

    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, title) VALUES (?, 'F01A 批量执行任务单')", [userId]);
    briefIds.push(brief.insertId);
    await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'research', '场地与约束', '请输出结论。', 'todo', 'none'), (?, ?, 2, 'plan', '平面功能关系', '请输出平面。', 'todo', 'none'), (?, ?, 3, 'review', '审核与验收', '请审核。', 'todo', 'none')", [brief.insertId, userId, brief.insertId, userId, brief.insertId, userId]);

    const started = await batchService.startBatch(userId, brief.insertId, {});
    check('启动批次返回 queued/running 且 total=3', ['queued', 'running'].includes(started.status) && started.totalCount === 3);
    const done = await waitBatch(userId, started.id);
    check('完整批次执行完成且 3 项成功', done.status === 'completed' && done.processedCount === 3 && done.doneCount === 3 && done.failedCount === 0, JSON.stringify({ status: done.status, p: done.processedCount, d: done.doneCount, f: done.failedCount }));
    check('结果包含逐项 run 状态', done.results.length === 3 && done.results.every((r) => r.status === 'succeeded' && r.runId));
    let denied = null;
    try { await batchService.getBatch(otherId, started.id); } catch (err) { denied = err; }
    check('非批次 owner 不能读批次', denied?.code === 'BATCH_NOT_FOUND');

    // maxTasks 限制
    const [brief2] = await db.query("INSERT INTO kbit_briefs (user_id, title) VALUES (?, 'F01A 限制任务单')", [userId]);
    briefIds.push(brief2.insertId);
    await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'research', '任务 A', '输出A', 'todo', 'none'), (?, ?, 2, 'plan', '任务 B', '输出B', 'todo', 'none')", [brief2.insertId, userId, brief2.insertId, userId]);
    const limited = await batchService.startBatch(userId, brief2.insertId, { maxTasks: 1 });
    const limitedDone = await waitBatch(userId, limited.id);
    check('maxTasks=1 只执行 1 项并停止', limitedDone.status === 'stopped_limit' && limitedDone.processedCount === 1 && limitedDone.totalCount === 2, JSON.stringify({ status: limitedDone.status, p: limitedDone.processedCount }));

    // 取消路径：直接构造 cancel_requested=1 的 queued 批次，执行器应立即取消
    const [cancelIns] = await db.query("INSERT INTO kbit_run_batches (user_id, brief_id, status, total_count, max_tasks, max_tokens, cancel_requested, results_json) VALUES (?, ?, 'queued', 2, 0, 0, 1, '[]')", [userId, brief2.insertId]);
    await batchService.executeBatch(cancelIns.insertId, userId, brief2.insertId);
    const [cancelRow] = await db.query('SELECT status, processed_count FROM kbit_run_batches WHERE id = ?', [cancelIns.insertId]);
    check('取消请求生效（批次 cancelled 且未执行任务）', cancelRow[0].status === 'cancelled' && Number(cancelRow[0].processed_count) === 0);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nF-01A（批量执行器）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
