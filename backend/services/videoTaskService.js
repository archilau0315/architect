const db = require('../db');
const { v4: uuidv4 } = require('uuid');

/**
 * 视频任务台账服务（P1-A）
 * 只负责任务记录的读写与状态映射；计费、网关转发仍由现有链路处理。
 * 所有按任务查询都必须带用户条件，避免跨用户读取。
 */

const STATUS_MAP = {
  queued: 'queued',
  pending: 'queued',
  in_progress: 'running',
  running: 'running',
  completed: 'succeeded',
  succeeded: 'succeeded',
  failed: 'failed',
  cancelled: 'cancelled'
};

const TASK_FIELDS = `task_id, user_id, client_request_id, upstream_task_id, model, prompt,
  status, progress, error_code, error_message, retry_count, video_ref, result_url,
  duration_seconds, expires_at, estimated_cost, actual_cost, charged_cost,
  settlement_status, usage_log_id, created_at, updated_at, completed_at, state_version`;

const toJsonText = (value) => (value == null ? null : JSON.stringify(value));

const mapUpstreamStatus = (upstreamStatus) => STATUS_MAP[upstreamStatus] || null;

const extractResultUrl = (payload) => {
  if (!payload) return null;
  return payload.url || payload.video_url || payload.content_url
    || payload.data?.url || payload.output?.url
    || payload.results?.[0]?.url || payload.results?.[0]?.video_url || null;
};

const serialize = (row) => {
  if (!row) return null;
  return {
    taskId: row.task_id,
    userId: row.user_id,
    clientRequestId: row.client_request_id,
    upstreamTaskId: row.upstream_task_id,
    model: row.model,
    prompt: row.prompt,
    status: row.status,
    progress: row.progress,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    retryCount: row.retry_count,
    videoRef: row.video_ref,
    resultUrl: row.result_url,
    durationSeconds: row.duration_seconds,
    expiresAt: row.expires_at,
    estimatedCost: Number(row.estimated_cost) || 0,
    actualCost: Number(row.actual_cost) || 0,
    chargedCost: Number(row.charged_cost) || 0,
    settlementStatus: row.settlement_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at
  };
};

const selectByTaskId = async (taskId, userId) => {
  const params = [taskId];
  let sql = `SELECT ${TASK_FIELDS} FROM kbit_video_tasks WHERE task_id = ?`;
  if (userId != null && userId !== '') {
    sql += ' AND user_id = ?';
    params.push(String(userId));
  }
  const [rows] = await db.query(`${sql} LIMIT 1`, params);
  return rows[0] || null;
};

/**
 * 创建任务（同一用户 + client_request_id 幂等）
 * @returns {Promise<{task: object|null, reused: boolean, error?: string}>}
 */
async function createTask({ userId, clientRequestId, model, prompt, params, assets }) {
  const userKey = userId == null ? null : String(userId);
  const requestKey = clientRequestId ? String(clientRequestId).slice(0, 64) : null;

  if (userKey && requestKey) {
    const [rows] = await db.query(
      `SELECT ${TASK_FIELDS} FROM kbit_video_tasks WHERE user_id = ? AND client_request_id = ? LIMIT 1`,
      [userKey, requestKey]
    );
    if (rows.length > 0) return { task: serialize(rows[0]), reused: true };
  }

  const taskId = uuidv4();
  try {
    await db.query(
      `INSERT INTO kbit_video_tasks
        (task_id, user_id, client_request_id, model, prompt, params_json, assets_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'submitting')`,
      [taskId, userKey, requestKey, model || 'unknown', prompt || null, toJsonText(params), toJsonText(assets)]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' && userKey && requestKey) {
      const [rows] = await db.query(
        `SELECT ${TASK_FIELDS} FROM kbit_video_tasks WHERE user_id = ? AND client_request_id = ? LIMIT 1`,
        [userKey, requestKey]
      );
      if (rows.length > 0) return { task: serialize(rows[0]), reused: true };
    }
    throw err;
  }

  const row = await selectByTaskId(taskId);
  return { task: serialize(row), reused: false };
}

/** 上游任务创建成功：回写上游 ID 与排队状态 */
async function setUpstreamTask(taskId, upstreamTaskId, status = 'queued') {
  const [result] = await db.query(
    `UPDATE kbit_video_tasks
     SET upstream_task_id = ?, status = ?, state_version = state_version + 1
     WHERE task_id = ?`,
    [upstreamTaskId, status, taskId]
  );
  return result.affectedRows > 0;
}

/** 把使用日志挂到任务上，便于逐任务对账 */
async function attachUsageLog(taskId, requestId) {
  if (!taskId || !requestId) return false;
  const [logs] = await db.query(
    `SELECT id FROM kbit_usage_logs
     WHERE request_id = ? AND feature = 'video_gen'
     ORDER BY id DESC LIMIT 1`,
    [requestId]
  );
  if (logs.length === 0) return false;
  await db.query('UPDATE kbit_video_tasks SET usage_log_id = ? WHERE task_id = ?', [logs[0].id, taskId]);
  return true;
}

/** 按上游任务 ID 更新状态、进度、结果或错误 */
async function updateByUpstream(upstreamTaskId, payload = {}) {
  if (!upstreamTaskId) return false;

  const sets = [];
  const params = [];
  const push = (column, value) => {
    if (value === undefined) return;
    sets.push(`${column} = ?`);
    params.push(value);
  };

  push('status', mapUpstreamStatus(payload.status) || payload.status);
  push('progress', typeof payload.progress === 'number' ? Math.max(0, Math.min(100, Math.round(payload.progress))) : undefined);
  push('error_code', payload.errorCode);
  push('error_message', payload.errorMessage ? String(payload.errorMessage).slice(0, 512) : undefined);
  push('result_url', payload.resultUrl);
  push('video_ref', payload.videoRef);
  push('duration_seconds', payload.durationSeconds);

  if (payload.status === 'completed' || payload.status === 'succeeded') {
    sets.push('progress = 100');
    sets.push('completed_at = COALESCE(completed_at, NOW())');
  }

  if (sets.length === 0) return false;
  sets.push('state_version = state_version + 1');
  params.push(upstreamTaskId);

  const [result] = await db.query(
    `UPDATE kbit_video_tasks SET ${sets.join(', ')} WHERE upstream_task_id = ?`,
    params
  );
  return result.affectedRows > 0;
}

/** 结算完成后回写实际费用与结算状态 */
async function markSettledByUpstream(upstreamTaskId, { actualCost, chargedCost, settlementStatus } = {}) {
  if (!upstreamTaskId) return false;
  const [result] = await db.query(
    `UPDATE kbit_video_tasks
     SET actual_cost = ?, charged_cost = ?, settlement_status = ?, state_version = state_version + 1
     WHERE upstream_task_id = ?`,
    [
      Number(actualCost) || 0,
      Number(chargedCost) || 0,
      settlementStatus === 'settled' ? 'settled' : (settlementStatus === 'failed' ? 'failed' : 'settled'),
      upstreamTaskId
    ]
  );
  return result.affectedRows > 0;
}

/** 查询单个任务（必须带用户） */
async function getTask(taskId, userId) {
  if (!taskId) return null;
  const row = await selectByTaskId(taskId, userId);
  return serialize(row);
}

/** 列出当前用户的任务 */
async function listTasks(userId, { limit = 20, offset = 0, status = null } = {}) {
  if (userId == null || userId === '') return [];
  const safeLimit = Math.max(1, Math.min(50, parseInt(limit, 10) || 20));
  const safeOffset = Math.max(0, parseInt(offset, 10) || 0);
  const params = [String(userId)];
  let sql = `SELECT ${TASK_FIELDS} FROM kbit_video_tasks WHERE user_id = ?`;
  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(safeLimit, safeOffset);
  const [rows] = await db.query(sql, params);
  return rows.map(serialize);
}

module.exports = {
  mapUpstreamStatus,
  extractResultUrl,
  serialize,
  createTask,
  setUpstreamTask,
  attachUsageLog,
  updateByUpstream,
  markSettledByUpstream,
  getTask,
  listTasks
};
