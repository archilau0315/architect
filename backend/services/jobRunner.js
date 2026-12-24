/**
 * 统一任务执行器（P0）—— 薄壳
 *
 * 这里只负责"排队、并发、超时、创建/取消/重试"；
 * 单个任务怎么跑完（装配输入、调厂商、落库）已下沉到 ./airun。
 * 协议：POST /api/jobs 创建 → GET /api/jobs/:id 查询 / SSE 订阅进度
 * 约束：密钥只在执行瞬间解密；任务表只记录 key_id，不落明文
 */
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const egress = require('./egressGateway');
const toolProtocol = require('./toolProtocolService');
const { JobQueue } = require('./jobQueue');
const airun = require('./airun');
const lifecycle = require('./airun/lifecycle');
const progressHub = require('./airun/progress');
const { jobScopeSummary } = require('./airun/input');

const MAX_CONCURRENCY = 2;
const MAX_ATTEMPTS = lifecycle.MAX_ATTEMPTS;
const SUPPORTED_TYPES = airun.SUPPORTED_TYPES;

const queue = new JobQueue();
let running = 0;

// B-05：按任务类型的最大运行时长（可用 JOB_TIMEOUT_MS 覆盖；心跳仅用于监控，不延长硬超时）
const JOB_TIMEOUTS = {
  chat: 10 * 60 * 1000,
  image: 10 * 60 * 1000,
  redraw: 10 * 60 * 1000,
  video: 45 * 60 * 1000,
  ppt: 5 * 60 * 1000,
  html: 5 * 60 * 1000,
  video_merge: 20 * 60 * 1000,
  knowledge_import: 30 * 60 * 1000
};
const DEFAULT_JOB_TIMEOUT_MS = 10 * 60 * 1000;

function normalizePriority(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-100, Math.min(100, Math.trunc(n)));
}

/** 入队并按优先级降序排序（同优先级保持 FIFO，依赖 V8 稳定排序） */
function enqueueJob(jobId, priority = 0) {
  queue.enqueue(jobId, priority);
}

const emit = progressHub.emit;

function subscribe(jobId, res) {
  return progressHub.subscribe(jobId, res);
}

/** 包装执行：运行期间每 15 秒写心跳（监控/排障用；硬超时按 started_at 计算） */
async function execute(jobId) {
  const heartbeat = setInterval(() => {
    db.query("UPDATE kbit_jobs SET heartbeat_at = NOW() WHERE job_id = ? AND status = 'running'", [jobId]).catch(() => {});
  }, 15000);
  if (heartbeat.unref) heartbeat.unref();
  try {
    await airun.runInner(jobId);
  } finally {
    clearInterval(heartbeat);
    await toolProtocol.finishToolCall(jobId);
  }
}

function pump() {
  if (process.env.JOB_RUNNER_PAUSED === 'true') return;
  while (running < MAX_CONCURRENCY && queue.size() > 0) {
    const jobId = queue.dequeue();
    running += 1;
    execute(jobId)
      .catch((err) => console.error('[JobRunner] 未捕获异常:', err.message))
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

/**
 * E4 变体关系：显式给了组就用组；只给父任务时，继承父任务的组，
 * 父任务本来没组就以它自己为基准开新组（支持"从第 2 版再分叉"）。
 */
async function resolveVariantLinks(input) {
  const rawGroup = input?.variantGroupId ? String(input.variantGroupId).trim().slice(0, 36) : '';
  const parentJobId = input?.parentJobId ? String(input.parentJobId).trim().slice(0, 36) : '';
  if (!rawGroup && !parentJobId) return null;
  let groupId = rawGroup;
  if (!groupId && parentJobId) {
    try {
      const [rows] = await db.query('SELECT variant_group_id FROM kbit_jobs WHERE job_id = ? LIMIT 1', [parentJobId]);
      groupId = rows[0]?.variant_group_id || parentJobId;
    } catch {
      groupId = parentJobId;
    }
  }
  return { groupId, parentJobId: parentJobId || null };
}

async function createJob({ userId, type, providerKey, model, input, priority = 0 }) {
  try {
    toolProtocol.validateEmployeeTask({ type, input: input || {}, providerKey });
  } catch (err) {
    await toolProtocol.recordRejected({ userId, type, input: input || {}, err });
    throw err;
  }
  // 创建任务前先做出口校验：同意/外发范围有问题直接返回 428/403，不产生失败 job
  if (providerKey && !egress.isLocalProvider(providerKey) && egress.PURPOSES.includes(type)) {
    await egress.assertEgress(userId, {
      projectId: input?.projectId || null,
      purpose: type,
      provider: providerKey,
      model,
      scopeSummary: jobScopeSummary(type, input || {}, model)
    });
  }
  const jobId = uuidv4();
  await db.query(
    `INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, priority, status, progress, input_json)
     VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, ?)`,
    [jobId, userId, type, providerKey, model, normalizePriority(priority), JSON.stringify(input || {})]
  );
  // 变体关系单写入：没执行 database/variants.sql 时降级忽略，任务照常创建
  const links = await resolveVariantLinks(input || {});
  if (links) {
    try {
      await db.query('UPDATE kbit_jobs SET variant_group_id = ?, parent_job_id = ? WHERE job_id = ?', [
        links.groupId, links.parentJobId, jobId
      ]);
    } catch (err) {
      console.warn('[JobRunner] 变体关系未落库（请先执行 database/variants.sql）:', err.code || err.message);
    }
  }
  try {
    await toolProtocol.recordRequest({
      userId, type, jobId,
      input: { ...(input || {}), providerKey, model }
    });
  } catch (err) {
    console.warn('[JobRunner] tool call 记录失败:', err.message);
  }
  enqueueJob(jobId, priority);
  setImmediate(pump);
  return jobId;
}

/** 用户取消：排队中直接取消；执行中打标，任务在下一次检查点终止 */
async function cancelJob(jobId, userId) {
  const job = await lifecycle.getJob(jobId);
  if (!job) return { ok: false, reason: 'NOT_FOUND' };
  if (userId && !(await lifecycle.canManageJob(userId, job))) return { ok: false, reason: 'FORBIDDEN' };
  if (!['queued', 'running'].includes(job.status)) return { ok: false, reason: 'NOT_CANCELLABLE' };

  lifecycle.cancels.add(jobId);
  await lifecycle.updateJob(jobId, {
    status: 'cancelled',
    error_code: 'CANCELLED',
    error_message: '用户取消',
    finished_at: new Date()
  });
  emit(jobId, 'failed', { jobId, status: 'cancelled', error: { code: 'CANCELLED', message: '用户取消' } });
  return { ok: true };
}

/** 失败 / 取消的任务重新排队；已达最大尝试次数则拒绝 */
async function retryJob(jobId, userId) {
  const job = await lifecycle.getJob(jobId);
  if (!job) return { ok: false, reason: 'NOT_FOUND' };
  if (userId && !(await lifecycle.canManageJob(userId, job))) return { ok: false, reason: 'FORBIDDEN' };
  if (!['failed', 'cancelled'].includes(job.status)) return { ok: false, reason: 'NOT_RETRYABLE' };
  if (Number(job.attempts || 0) >= MAX_ATTEMPTS) return { ok: false, reason: 'MAX_ATTEMPTS' };

  lifecycle.cancels.delete(jobId);
  lifecycle.timeouts.delete(jobId);
  await lifecycle.updateJob(jobId, {
    status: 'queued',
    progress: 0,
    error_code: null,
    error_message: null,
    output_json: null,
    started_at: null,
    finished_at: null
  });
  enqueueJob(jobId, job.priority);
  setImmediate(pump);
  return { ok: true };
}

/** 服务重启后：运行中的任务安全标记失败（不重复执行）；排队中的任务重新入队（去重） */
async function recoverInterruptedJobs() {
  try {
    // 运行中的任务可能已产生外部副作用，重启后不自动重跑，留记录由用户手动重试
    await db.query(
      "UPDATE kbit_jobs SET status='failed', error_code='SERVER_RESTART', error_message='服务重启中断，已安全标记失败；请手动重试' WHERE status='running'"
    );

    const [rows] = await db.query(
      "SELECT job_id, priority FROM kbit_jobs WHERE status='queued' ORDER BY priority DESC, created_at ASC LIMIT 200"
    );
    const queued = new Set(queue.ids());
    let added = 0;
    rows.forEach((row) => {
      if (!queued.has(row.job_id)) {
        enqueueJob(row.job_id, row.priority);
        queued.add(row.job_id);
        added += 1;
      }
    });
    if (added > 0) setImmediate(pump);
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[JobRunner] 任务恢复失败:', err.message);
    }
  }
}

/** B-05 watchdog：按 started_at 的硬超时判定；不依赖心跳是否更新 */
async function checkJobTimeouts(now = Date.now()) {
  const [rows] = await db.query("SELECT job_id, user_id, type, started_at FROM kbit_jobs WHERE status = 'running'");
  let timedOut = 0;
  for (const job of rows) {
    if (!job.started_at) continue;
    const limit = Number(process.env.JOB_TIMEOUT_MS) > 0
      ? Number(process.env.JOB_TIMEOUT_MS)
      : (JOB_TIMEOUTS[job.type] || DEFAULT_JOB_TIMEOUT_MS);
    if (now - new Date(job.started_at).getTime() <= limit) continue;
    lifecycle.timeouts.add(job.job_id);
    lifecycle.cancels.add(job.job_id);
    try {
      await lifecycle.updateJob(job.job_id, {
        status: 'failed',
        error_code: 'JOB_TIMEOUT',
        error_message: '任务运行超时，已终止',
        finished_at: new Date()
      });
      emit(job.job_id, 'failed', { jobId: job.job_id, status: 'failed', error: { code: 'JOB_TIMEOUT', message: '任务运行超时，已终止' } });
      timedOut += 1;
    } catch {
      lifecycle.timeouts.delete(job.job_id);
      lifecycle.cancels.delete(job.job_id);
    }
  }
  return timedOut;
}

const timeoutWatchdog = setInterval(() => {
  checkJobTimeouts().catch(() => {});
}, 60000);
if (timeoutWatchdog.unref) timeoutWatchdog.unref();

module.exports = {
  createJob,
  getJob: lifecycle.getJob,
  cancelJob,
  retryJob,
  subscribe,
  emit,
  recoverInterruptedJobs,
  checkJobTimeouts,
  getQueueSnapshot: () => queue.snapshot(),
  SUPPORTED_TYPES
};
