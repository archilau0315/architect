/**
 * F-01A-01 任务链批量执行器
 * - 后台顺序执行 brief 的 todo/failed 任务项（taskRunService）
 * - 持久化进度/结果/失败；支持 maxTasks、maxTokens（token 预算近似成本上限）、取消
 * - 单步失败不拖垮整批；批次结束后可重新 startBatch 重试失败/待办项
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');
const taskRunService = require('./taskRunService');

const TERMINAL = ['completed', 'completed_with_failures', 'cancelled', 'stopped_limit', 'failed'];
const POLL_MS = Number(process.env.F01A_BATCH_POLL_MS || 2000);
const TASK_TIMEOUT_MS = Number(process.env.F01A_BATCH_TASK_TIMEOUT_MS || 180000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}
function mapBatch(row) {
  if (!row) return null;
  return {
    id: Number(row.id), briefId: Number(row.brief_id), userId: row.user_id, status: row.status,
    totalCount: Number(row.total_count) || 0, processedCount: Number(row.processed_count) || 0,
    doneCount: Number(row.done_count) || 0, failedCount: Number(row.failed_count) || 0, skippedCount: Number(row.skipped_count) || 0,
    maxTasks: Number(row.max_tasks) || 0, maxTokens: Number(row.max_tokens) || 0, totalTokens: Number(row.total_tokens) || 0,
    cancelRequested: Boolean(row.cancel_requested), currentItemId: row.current_item_id ? Number(row.current_item_id) : null,
    currentRunId: row.current_run_id ? Number(row.current_run_id) : null,
    results: parseJson(row.results_json, []), errorMessage: row.error_message || null,
    createdAt: row.created_at, startedAt: row.started_at || null, finishedAt: row.finished_at || null
  };
}

async function loadBatchRow(batchId) {
  const [rows] = await db.query('SELECT * FROM kbit_run_batches WHERE id = ? LIMIT 1', [batchId]);
  if (!rows[0]) throw bad('BATCH_NOT_FOUND', '批次不存在或无权访问');
  return rows[0];
}

async function authorizeBrief(userId, briefId, requireWrite = false) {
  const [rows] = await db.query('SELECT id, project_id, user_id FROM kbit_briefs WHERE id = ? LIMIT 1', [briefId]);
  if (!rows[0]) throw bad('BRIEF_NOT_FOUND', '任务单不存在或无权访问');
  const brief = rows[0];
  if (rows[0].project_id && flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(userId, Number(brief.project_id));
    if (!role) throw bad('BRIEF_NOT_FOUND', '任务单不存在或无权访问');
    if (requireWrite && !['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 可以执行任务链');
  } else if (String(brief.user_id) !== String(userId)) {
    throw bad('BRIEF_NOT_FOUND', '任务单不存在或无权访问');
  }
  return brief;
}

async function authorizeBatch(userId, row, requireWrite = false) {
  if (String(row.user_id) === String(userId)) return;
  if (flags.isEnabled('RBAC')) {
    const [briefs] = await db.query('SELECT project_id FROM kbit_briefs WHERE id = ? LIMIT 1', [row.brief_id]);
    if (briefs[0]?.project_id) {
      const role = await rbac.getRole(userId, Number(briefs[0].project_id));
      if (role && (!requireWrite || ['owner', 'editor'].includes(role))) return;
    }
  }
  throw bad('BATCH_NOT_FOUND', '批次不存在或无权访问');
}

async function startBatch(userId, briefId, { maxTasks = 0, maxTokens = 0 } = {}) {
  await authorizeBrief(userId, briefId, true);
  const safeMaxTasks = Math.max(0, Math.min(500, Number(maxTasks) || 0));
  const safeMaxTokens = Math.max(0, Math.min(10000000, Number(maxTokens) || 0));
  const [active] = await db.query("SELECT id FROM kbit_run_batches WHERE brief_id = ? AND status IN ('queued','running') LIMIT 1", [briefId]);
  if (active[0]) throw bad('BATCH_ACTIVE', `该任务单已有运行中的批次 #${active[0].id}`);
  const [items] = await db.query("SELECT id, title, status FROM kbit_brief_items WHERE brief_id = ? AND status IN ('todo','failed') ORDER BY seq ASC, id ASC", [briefId]);
  if (items.length === 0) throw bad('VALIDATION_FAILED', '没有可执行的任务项（todo/failed）');
  const [insert] = await db.query(
    'INSERT INTO kbit_run_batches (user_id, brief_id, status, total_count, max_tasks, max_tokens, results_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [userId, briefId, 'queued', items.length, safeMaxTasks, safeMaxTokens, '[]']
  );
  const batchId = insert.insertId;
  setImmediate(() => { executeBatch(batchId, userId, briefId).catch((err) => console.error('[RunBatch] execute failed:', err.message)); });
  return mapBatch(await loadBatchRow(batchId));
}

async function executeBatch(batchId, userId, briefId) {
  let batch;
  try {
    batch = await loadBatchRow(batchId);
    await db.query("UPDATE kbit_run_batches SET status = 'running', started_at = NOW() WHERE id = ?", [batchId]);
    const [items] = await db.query("SELECT id, title, status FROM kbit_brief_items WHERE brief_id = ? AND status IN ('todo','failed') ORDER BY seq ASC, id ASC", [briefId]);
    const results = [];
    let done = 0; let failed = 0; let skipped = 0; let processed = 0; let totalTokens = 0;
    let finalStatus = null;

    for (const item of items) {
      const [curRows] = await db.query('SELECT cancel_requested, processed_count FROM kbit_run_batches WHERE id = ? LIMIT 1', [batchId]);
      if (curRows[0]?.cancel_requested) { finalStatus = 'cancelled'; break; }
      if (Number(batch.max_tasks) > 0 && processed >= Number(batch.max_tasks)) { finalStatus = 'stopped_limit'; break; }
      if (Number(batch.max_tokens) > 0 && totalTokens >= Number(batch.max_tokens)) { finalStatus = 'stopped_limit'; break; }

      await db.query('UPDATE kbit_run_batches SET current_item_id = ?, current_run_id = NULL WHERE id = ?', [item.id, batchId]);
      let run = null; let error = null; let resultStatus = 'failed';
      try {
        const started = await taskRunService.startTaskRun(userId, item.id, { idempotencyKey: `batch-${batchId}-${item.id}` });
        run = started.run;
        if (started.blocked) {
          resultStatus = 'blocked';
        } else {
          const t0 = Date.now();
          while (run && ['queued', 'running'].includes(run.status) && Date.now() - t0 < TASK_TIMEOUT_MS) {
            await sleep(POLL_MS);
            const [cr] = await db.query('SELECT cancel_requested FROM kbit_run_batches WHERE id = ? LIMIT 1', [batchId]);
            if (cr[0]?.cancel_requested) {
              try { run = await taskRunService.cancelTaskRun(userId, run.id); } catch { /* ignore */ }
              finalStatus = 'cancelled';
              break;
            }
            run = await taskRunService.getRun(userId, run.id);
          }
          if (run && ['queued', 'running'].includes(run.status)) {
            try { run = await taskRunService.cancelTaskRun(userId, run.id); } catch { /* ignore */ }
            resultStatus = 'timeout';
            error = '任务超时';
          } else if (run && run.status === 'succeeded') resultStatus = 'succeeded';
          else if (run && run.status === 'done') resultStatus = 'succeeded';
        }
        if (run) await db.query('UPDATE kbit_run_batches SET current_run_id = ? WHERE id = ?', [run.id, batchId]);
      } catch (err) {
        error = err.message || String(err);
        resultStatus = 'failed';
        if (err.code === 'RBAC_FORBIDDEN' || err.code === 'NOT_FOUND') finalStatus = err.code === 'RBAC_FORBIDDEN' ? 'failed' : finalStatus;
      }

      if (resultStatus === 'succeeded') done += 1;
      else if (resultStatus === 'blocked') skipped += 1;
      else if (resultStatus !== 'cancelled') failed += 1;
      processed += 1;
      const tokens = Number(run?.cost?.usage?.totalTokens || 0);
      totalTokens += tokens;
      results.push({ itemId: Number(item.id), title: item.title, runId: run ? Number(run.id) : null, runNo: run?.runNo || null, status: resultStatus, error: error || run?.errorMessage || null, tokens });
      await db.query(
        'UPDATE kbit_run_batches SET processed_count = ?, done_count = ?, failed_count = ?, skipped_count = ?, total_tokens = ?, current_run_id = ?, results_json = ? WHERE id = ?',
        [processed, done, failed, skipped, totalTokens, run ? run.id : null, JSON.stringify(results), batchId]
      );
      if (finalStatus === 'cancelled') break;
    }

    if (!finalStatus) finalStatus = failed > 0 ? 'completed_with_failures' : 'completed';
    await db.query('UPDATE kbit_run_batches SET status = ?, finished_at = NOW(), current_item_id = NULL, current_run_id = NULL WHERE id = ?', [finalStatus, batchId]);
  } catch (err) {
    await db.query('UPDATE kbit_run_batches SET status = ?, error_message = ?, finished_at = NOW() WHERE id = ?', ['failed', String(err.message || err).slice(0, 500), batchId]).catch(() => {});
  }
}

async function getBatch(userId, batchId) {
  const row = await loadBatchRow(batchId);
  await authorizeBatch(userId, row, false);
  return mapBatch(row);
}

async function cancelBatch(userId, batchId) {
  const row = await loadBatchRow(batchId);
  await authorizeBatch(userId, row, true);
  if (TERMINAL.includes(row.status)) return mapBatch(row);
  await db.query('UPDATE kbit_run_batches SET cancel_requested = 1 WHERE id = ?', [batchId]);
  return mapBatch(await loadBatchRow(batchId));
}

async function listBatches(userId, briefId) {
  await authorizeBrief(userId, briefId, false);
  const [rows] = await db.query('SELECT * FROM kbit_run_batches WHERE brief_id = ? ORDER BY id DESC LIMIT 20', [briefId]);
  return rows.map(mapBatch);
}

module.exports = { startBatch, executeBatch, getBatch, cancelBatch, listBatches };
