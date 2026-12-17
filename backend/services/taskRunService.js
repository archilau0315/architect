/**
 * B-04 TaskRun 状态机与依赖（基于 kbit_brief_items 作为 Task 的过渡实现）
 * - 每次重试 = 新 TaskRun（run_no 递增）；idempotency key 防重复
 * - 依赖未完成 -> TaskRun blocked + 任务 blocked；不调用模型
 * - 取消仅作用于 queued/running，已完成 run 不受影响
 * - 任务状态双写 kbit_brief_items，保留旧任务单读取
 */
const db = require('../db');
const jobRunner = require('./jobRunner');
const briefService = require('./briefService');
const designBrief = require('./designBriefService');
const directionService = require('./directionService');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function mapRun(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    taskId: Number(row.task_id),
    projectId: Number(row.project_id),
    runNo: Number(row.run_no),
    status: row.status,
    jobId: row.job_id || null,
    provider: row.provider || null,
    model: row.model || null,
    directionId: row.direction_id ? Number(row.direction_id) : null,
    idempotencyKey: row.idempotency_key || null,
    output: parseJson(row.output_json, null),
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    cost: parseJson(row.cost_json, null),
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null,
    createdAt: row.created_at
  };
}

async function loadTask(userId, taskId, requireWrite = false) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query(
        `SELECT i.*, b.project_id, b.title AS plan_title, b.direction_status
           FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE i.id = ? LIMIT 1`,
        [taskId]
      )
    : await db.query(
        `SELECT i.*, b.project_id, b.title AS plan_title, b.direction_status
           FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE i.id = ? AND i.user_id = ? LIMIT 1`,
        [taskId, userId]
      );
  if (!rows[0]) throw bad('NOT_FOUND', '任务不存在或无权访问');
  if (useRbac) {
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!role) throw bad('NOT_FOUND', '任务不存在或无权访问');
      if (requireWrite && !['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '无权执行该操作');
    } else if (String(rows[0].user_id) !== String(userId)) throw bad('NOT_FOUND', '任务不存在或无权访问');
  }
  return rows[0];
}

async function loadRun(userId, runId, requireWrite = false) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_task_runs WHERE id = ? LIMIT 1', [runId])
    : await db.query('SELECT * FROM kbit_task_runs WHERE id = ? AND user_id = ? LIMIT 1', [runId, userId]);
  if (!rows[0]) throw bad('NOT_FOUND', '任务运行不存在或无权访问');
  if (useRbac) {
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!role) throw bad('NOT_FOUND', '任务运行不存在或无权访问');
      if (requireWrite && !['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '无权执行该操作');
    } else if (String(rows[0].user_id) !== String(userId)) throw bad('NOT_FOUND', '任务运行不存在或无权访问');
  }
  return rows[0];
}

async function currentContext(userId, task) {
  const useRbac = flags.isEnabled('RBAC');
  const [briefRows] = useRbac
    ? await db.query('SELECT current_version FROM kbit_design_briefs WHERE project_id = ? LIMIT 1', [task.project_id])
    : await db.query('SELECT current_version FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? LIMIT 1', [userId, task.project_id]);
  let briefVersionId = null;
  let directionId = null;
  if (briefRows[0]?.current_version) {
    const [versionRows] = useRbac
      ? await db.query(
          "SELECT id FROM kbit_design_brief_versions WHERE brief_id = (SELECT id FROM kbit_design_briefs WHERE project_id = ? LIMIT 1) AND version = ? AND status = 'confirmed' LIMIT 1",
          [task.project_id, briefRows[0].current_version]
        )
      : await db.query(
          "SELECT id FROM kbit_design_brief_versions WHERE brief_id = (SELECT id FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? LIMIT 1) AND version = ? AND status = 'confirmed' LIMIT 1",
          [userId, task.project_id, briefRows[0].current_version]
        );
    briefVersionId = versionRows[0] ? Number(versionRows[0].id) : null;
    if (briefVersionId) {
      const [dirRows] = useRbac
        ? await db.query("SELECT id FROM kbit_directions WHERE project_id = ? AND brief_version_id = ? AND status = 'approved' LIMIT 1", [task.project_id, briefVersionId])
        : await db.query("SELECT id FROM kbit_directions WHERE user_id = ? AND project_id = ? AND brief_version_id = ? AND status = 'approved' LIMIT 1", [userId, task.project_id, briefVersionId]);
      directionId = dirRows[0] ? Number(dirRows[0].id) : null;
    }
  }
  return { briefVersionId, directionId };
}

async function syncRun(row) {
  if (!row.job_id || !['queued', 'running'].includes(row.status)) return row;
  let job;
  try { job = await jobRunner.getJob(row.job_id); } catch { return row; }
  if (!job) return row;
  if (job.provider_key || job.model) {
    await db.query('UPDATE kbit_task_runs SET provider = COALESCE(?, provider), model = COALESCE(?, model) WHERE id = ?', [job.provider_key || null, job.model || null, row.id]);
  }

  if (job.status === 'succeeded') {
    const output = parseJson(job.output_json, {});
    await db.query(
      "UPDATE kbit_task_runs SET status = 'succeeded', output_json = ?, cost_json = ?, finished_at = NOW(), error_code = NULL, error_message = NULL WHERE id = ?",
      [JSON.stringify(output), JSON.stringify({ usage: job.usage || null, estimate: null }), row.id]
    );
    await db.query(
      `UPDATE kbit_brief_items SET status = 'review', output_json = ?, blocked_reason = NULL
        WHERE id = ? AND user_id = ? AND status IN ('queued','running') AND job_id = ?`,
      [JSON.stringify({ text: output.text || '' }), row.task_id, row.user_id, row.job_id]
    );
  } else if (job.status === 'failed' || job.status === 'cancelled') {
    const status = job.status;
    await db.query(
      "UPDATE kbit_task_runs SET status = ?, error_code = ?, error_message = ?, finished_at = NOW() WHERE id = ?",
      [status, job.error_code || (status === 'cancelled' ? 'CANCELLED' : 'TASK_FAILED'), String(job.error_message || '').slice(0, 500), row.id]
    );
    await db.query(
      `UPDATE kbit_brief_items SET status = 'failed', output_json = ?, blocked_reason = ?
        WHERE id = ? AND user_id = ? AND status IN ('queued','running') AND job_id = ?`,
      [JSON.stringify({ error: job.error_message || '任务失败' }), String(job.error_message || '任务失败').slice(0, 500), row.task_id, row.user_id, row.job_id]
    );
  } else if (job.status === 'running') {
    await db.query("UPDATE kbit_task_runs SET status = 'running', started_at = COALESCE(started_at, NOW()) WHERE id = ?", [row.id]);
  }
  const fresh = await loadRun(row.user_id, row.id);
  return fresh;
}

async function listRuns(userId, taskId) {
  await loadTask(userId, taskId);
  const useRbac = flags.isEnabled('RBAC');
  const runSql = useRbac ? 'SELECT * FROM kbit_task_runs WHERE task_id = ? ORDER BY run_no DESC' : 'SELECT * FROM kbit_task_runs WHERE user_id = ? AND task_id = ? ORDER BY run_no DESC';
  const runParams = useRbac ? [taskId] : [userId, taskId];
  const [rows] = await db.query(runSql, runParams);
  for (const row of rows) {
    if (['queued', 'running'].includes(row.status)) await syncRun(row);
  }
  const [fresh] = await db.query(runSql, runParams);
  return fresh.map(mapRun);
}

async function getRun(userId, runId) {
  const row = await loadRun(userId, runId);
  const synced = ['queued', 'running'].includes(row.status) ? await syncRun(row) : row;
  return mapRun(synced);
}

// ---------- 依赖 ----------

async function listDependencies(userId, taskId) {
  await loadTask(userId, taskId);
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query(
        `SELECT d.depends_on_task_id, i.title, i.status, i.stale
           FROM kbit_task_dependencies d JOIN kbit_brief_items i ON i.id = d.depends_on_task_id
          WHERE d.task_id = ? ORDER BY i.seq ASC`,
        [taskId]
      )
    : await db.query(
        `SELECT d.depends_on_task_id, i.title, i.status, i.stale
           FROM kbit_task_dependencies d JOIN kbit_brief_items i ON i.id = d.depends_on_task_id AND i.user_id = d.user_id
          WHERE d.task_id = ? AND d.user_id = ? ORDER BY i.seq ASC`,
        [taskId, userId]
      );
  return rows.map((row) => ({ taskId: Number(row.depends_on_task_id), title: row.title, status: row.status, stale: Boolean(row.stale) }));
}

async function addDependency(userId, taskId, dependsOnTaskId) {
  if (Number(taskId) === Number(dependsOnTaskId)) throw bad('VALIDATION_FAILED', '任务不能依赖自己');
  const task = await loadTask(userId, taskId, true);
  const upstream = await loadTask(userId, dependsOnTaskId, true);
  if (Number(task.project_id) !== Number(upstream.project_id)) throw bad('VALIDATION_FAILED', '依赖任务必须属于同一项目');

  const [edges] = await db.query('SELECT task_id, depends_on_task_id FROM kbit_task_dependencies WHERE user_id = ?', [userId]);
  const graph = new Map();
  for (const edge of edges) {
    const key = Number(edge.task_id);
    if (!graph.has(key)) graph.set(key, []);
    graph.get(key).push(Number(edge.depends_on_task_id));
  }
  const stack = [Number(dependsOnTaskId)];
  const seen = new Set();
  while (stack.length) {
    const node = stack.pop();
    if (node === Number(taskId)) throw bad('VALIDATION_FAILED', '添加依赖会形成循环');
    if (seen.has(node)) continue;
    seen.add(node);
    for (const next of graph.get(node) || []) stack.push(next);
  }
  await db.query('INSERT IGNORE INTO kbit_task_dependencies (task_id, depends_on_task_id, user_id) VALUES (?, ?, ?)', [taskId, dependsOnTaskId, userId]);
  return listDependencies(userId, taskId);
}

async function removeDependency(userId, taskId, dependsOnTaskId) {
  await loadTask(userId, taskId, true);
  await db.query('DELETE FROM kbit_task_dependencies WHERE user_id = ? AND task_id = ? AND depends_on_task_id = ?', [userId, taskId, dependsOnTaskId]);
  return listDependencies(userId, taskId);
}

// ---------- 运行 ----------

async function nextRunNo(taskId) {
  const [rows] = await db.query('SELECT COALESCE(MAX(run_no), 0) + 1 AS n FROM kbit_task_runs WHERE task_id = ?', [taskId]);
  return Number(rows[0].n);
}

async function startTaskRun(userId, taskId, { providerKey = null, model = null, idempotencyKey = null, directionId = null } = {}) {
  const task = await loadTask(userId, taskId, true);
  const useRbac = flags.isEnabled('RBAC');
  if (idempotencyKey) {
    const [existing] = await db.query('SELECT * FROM kbit_task_runs WHERE user_id = ? AND task_id = ? AND idempotency_key = ? LIMIT 1', [userId, taskId, String(idempotencyKey).slice(0, 128)]);
    if (existing[0]) {
      const run = ['queued', 'running'].includes(existing[0].status) ? await syncRun(existing[0]) : existing[0];
      return { run: mapRun(run), idempotent: true };
    }
  }
  let overrideDirectionId = null;
  if (directionId) {
    const [dirRows] = await db.query('SELECT id, project_id FROM kbit_directions WHERE id = ? AND user_id = ? LIMIT 1', [Number(directionId), userId]);
    if (!dirRows[0] || Number(dirRows[0].project_id) !== Number(task.project_id)) {
      throw bad('DIRECTION_NOT_FOUND', '方向不存在或不属于当前项目');
    }
    overrideDirectionId = Number(dirRows[0].id);
  }
  if (task.status === 'done' && !overrideDirectionId) throw bad('VERSION_CONFLICT', '已完成任务不可重跑（如需修改请先标记待复核）');

  if (flags.isEnabled('DESIGN_BRIEF') && task.project_id) {
    await designBrief.assertG1(userId, task.project_id);
    await directionService.assertG2(userId, task.project_id);
  }

  const blockers = (await listDependencies(userId, taskId)).filter((dep) => dep.status !== 'done');
  const context = await currentContext(userId, task);
  if (overrideDirectionId) context.directionId = overrideDirectionId;
  const inputSnapshot = {
    task: { id: Number(task.id), title: task.title, instruction: task.instruction, kind: task.kind, agentId: task.agent_id ? Number(task.agent_id) : null },
    projectId: task.project_id ? Number(task.project_id) : null,
    briefId: Number(task.brief_id),
    briefVersionId: context.briefVersionId,
    directionId: context.directionId,
    providerKey,
    model,
    capturedAt: new Date().toISOString()
  };

  if (blockers.length > 0) {
    const runNo = await nextRunNo(taskId);
    const reason = `等待依赖任务：${blockers.map((b) => b.title).join('、')}`.slice(0, 500);
    const [insert] = await db.query(
      `INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, employee_id, input_snapshot_json, direction_id, provider, model, error_code, error_message, idempotency_key, finished_at)
       VALUES (?, ?, ?, ?, 'blocked', ?, ?, ?, ?, ?, 'DEPENDENCY_PENDING', ?, ?, NOW())`,
      [userId, task.project_id || 0, taskId, runNo, task.agent_id || null, JSON.stringify(inputSnapshot), context.directionId, providerKey, model, reason, idempotencyKey ? String(idempotencyKey).slice(0, 128) : null]
    );
    await db.query(
      useRbac ? "UPDATE kbit_brief_items SET status = 'blocked', blocked_reason = ? WHERE id = ?" : "UPDATE kbit_brief_items SET status = 'blocked', blocked_reason = ? WHERE id = ? AND user_id = ?",
      useRbac ? [reason, taskId] : [reason, taskId, userId]
    );
    return { run: mapRun(await loadRun(userId, insert.insertId)), blocked: true, blockers };
  }

  const runNo = await nextRunNo(taskId);
  const [insert] = await db.query(
    `INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, employee_id, input_snapshot_json, direction_id, provider, model, idempotency_key)
     VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
    [userId, task.project_id || 0, taskId, runNo, task.agent_id || null, JSON.stringify(inputSnapshot), context.directionId, providerKey, model, idempotencyKey ? String(idempotencyKey).slice(0, 128) : null]
  );
  const runId = insert.insertId;

  await db.query(
    useRbac ? "UPDATE kbit_brief_items SET status = 'queued', stale = 0, blocked_reason = NULL WHERE id = ?" : "UPDATE kbit_brief_items SET status = 'queued', stale = 0, blocked_reason = NULL WHERE id = ? AND user_id = ?",
    useRbac ? [taskId] : [taskId, userId]
  );
  try {
    const result = await briefService.startItem(userId, taskId);
    if (result && result.jobId) {
      let job = null;
      try { job = await jobRunner.getJob(result.jobId); } catch { job = null; }
      await db.query(
        "UPDATE kbit_task_runs SET job_id = ?, status = 'running', started_at = NOW(), provider = COALESCE(?, provider), model = COALESCE(?, model) WHERE id = ?",
        [result.jobId, job?.provider_key || null, job?.model || null, runId]
      );
    } else {
      const [itemRows] = await db.query('SELECT output_json, status FROM kbit_brief_items WHERE id = ?', [taskId]);
      await db.query(
        "UPDATE kbit_task_runs SET status = 'succeeded', output_json = ?, finished_at = NOW(), cost_json = ? WHERE id = ?",
        [itemRows[0]?.output_json || JSON.stringify({ text: '' }), JSON.stringify({ usage: null, estimate: null }), runId]
      );
    }
  } catch (err) {
    await db.query(
      "UPDATE kbit_task_runs SET status = 'failed', error_code = ?, error_message = ?, finished_at = NOW() WHERE id = ?",
      [err.code || 'TASK_RUN_FAILED', String(err.message || '执行失败').slice(0, 500), runId]
    );
    await db.query(
      useRbac
        ? "UPDATE kbit_brief_items SET status = 'failed', blocked_reason = ? WHERE id = ? AND status IN ('queued','running','todo','failed','blocked','cancelled')"
        : "UPDATE kbit_brief_items SET status = 'failed', blocked_reason = ? WHERE id = ? AND user_id = ? AND status IN ('queued','running','todo','failed','blocked','cancelled')",
      useRbac ? [String(err.message || '执行失败').slice(0, 500), taskId] : [String(err.message || '执行失败').slice(0, 500), taskId, userId]
    );
    throw err;
  }
  return { run: mapRun(await loadRun(userId, runId)) };
}

async function cancelTaskRun(userId, runId) {
  const row = await loadRun(userId, runId, true);
  const useRbac = flags.isEnabled('RBAC');
  if (!['queued', 'running'].includes(row.status)) {
    throw bad('VERSION_CONFLICT', '任务已结束，不能取消', { run: mapRun(row) });
  }
  if (row.job_id) {
    await jobRunner.cancelJob(row.job_id, row.user_id || userId);
  }
  await db.query("UPDATE kbit_task_runs SET status = 'cancelled', error_code = 'CANCELLED', error_message = '用户取消', finished_at = NOW() WHERE id = ?", [runId]);
  if (row.job_id) {
    await db.query(
      useRbac
        ? "UPDATE kbit_brief_items SET status = 'cancelled' WHERE id = ? AND status IN ('queued','running') AND job_id = ?"
        : "UPDATE kbit_brief_items SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status IN ('queued','running') AND job_id = ?",
      useRbac ? [row.task_id, row.job_id] : [row.task_id, row.user_id || userId, row.job_id]
    );
  }
  return mapRun(await loadRun(userId, runId));
}

async function retryTaskRun(userId, runId, { idempotencyKey = null } = {}) {
  const row = await loadRun(userId, runId, true);
  if (['succeeded'].includes(row.status)) throw bad('VERSION_CONFLICT', '已成功的运行无需重试');
  return startTaskRun(userId, row.task_id, { providerKey: row.provider, model: row.model, idempotencyKey });
}

module.exports = {
  listRuns,
  getRun,
  startTaskRun,
  cancelTaskRun,
  retryTaskRun,
  listDependencies,
  addDependency,
  removeDependency
};
