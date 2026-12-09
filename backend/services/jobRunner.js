/**
 * 统一任务执行器（P0）
 *
 * 协议：POST /api/jobs 创建 → GET /api/jobs/:id 查询 / SSE 订阅进度
 * 约束：密钥只在执行瞬间解密；任务表只记录 key_id，不落明文
 */
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { decrypt } = require('./keyVault');
const providerRegistry = require('./providerRegistry');
const adapters = require('../providers');

const MAX_CONCURRENCY = 2;
const SUPPORTED_TYPES = ['chat', 'image'];

const queue = [];
const listeners = new Map(); // jobId -> Set<res>
let running = 0;

function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

function emit(jobId, event, payload) {
  const set = listeners.get(jobId);
  if (!set) return;
  set.forEach((res) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      /* 连接已断开，由 close 事件清理 */
    }
  });
}

async function updateJob(jobId, fields) {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const sql = `UPDATE kbit_jobs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE job_id = ?`;
  await db.query(sql, [...keys.map((k) => fields[k]), jobId]);
}

async function getJob(jobId) {
  const [rows] = await db.query('SELECT * FROM kbit_jobs WHERE job_id = ? LIMIT 1', [jobId]);
  return rows[0] || null;
}

async function runChat(job, input, provider, apiKey) {
  return adapters.chat(provider, apiKey, {
    model: job.model,
    messages: input.messages,
    temperature: input.temperature,
    maxTokens: input.maxTokens,
    jsonMode: input.jsonMode
  });
}

async function runImage(job, input, provider, apiKey) {
  return adapters.image(provider, apiKey, {
    model: job.model,
    prompt: input.prompt,
    size: input.size,
    n: input.n,
    aspectRatio: input.aspectRatio
  });
}

async function execute(jobId) {
  const job = await getJob(jobId);
  if (!job || job.status !== 'queued') return;

  await updateJob(jobId, { status: 'running', progress: 5, started_at: new Date() });
  emit(jobId, 'progress', { jobId, status: 'running', progress: 5 });

  try {
    const input = parseJson(job.input_json, {});
    if (!SUPPORTED_TYPES.includes(job.type)) {
      throw Object.assign(new Error('该任务类型暂未开放'), { code: 'NOT_IMPLEMENTED' });
    }

    const [keyRows] = await db.query(
      'SELECT * FROM kbit_user_api_keys WHERE id = ? AND user_id = ? LIMIT 1',
      [input.keyId, job.user_id]
    );
    if (keyRows.length === 0) {
      throw Object.assign(new Error('未找到可用的密钥'), { code: 'KEY_NOT_CONFIGURED' });
    }

    const provider = await providerRegistry.getProvider(job.provider_key, job.user_id);
    if (!provider) {
      throw Object.assign(new Error('厂商不存在'), { code: 'PROVIDER_NOT_FOUND' });
    }

    emit(jobId, 'progress', { jobId, status: 'running', progress: 30 });
    await updateJob(jobId, { progress: 30 });

    const apiKey = decrypt({
      cipher: keyRows[0].key_cipher,
      iv: keyRows[0].key_iv,
      tag: keyRows[0].key_tag
    });

    const result = job.type === 'chat'
      ? await runChat(job, input, provider, apiKey)
      : await runImage(job, input, provider, apiKey);

    const output = job.type === 'chat'
      ? { text: result.text, finishReason: result.finishReason }
      : { images: result.images };

    await updateJob(jobId, {
      status: 'succeeded',
      progress: 100,
      output_json: JSON.stringify(output),
      cost_json: JSON.stringify({ usage: result.usage || null, billing: 'byok' }),
      finished_at: new Date()
    });
    emit(jobId, 'done', { jobId, status: 'succeeded', progress: 100, output });
  } catch (err) {
    const code = err.code || 'JOB_FAILED';
    const message = String(err.message || '任务执行失败').slice(0, 500);
    console.error(`[JobRunner] 任务失败 ${jobId} [${code}]: ${message}`);
    try {
      await updateJob(jobId, {
        status: 'failed',
        error_code: code,
        error_message: message,
        finished_at: new Date()
      });
    } catch (dbErr) {
      console.error('[JobRunner] 写入失败状态出错:', dbErr.message);
    }
    emit(jobId, 'failed', { jobId, status: 'failed', error: { code, message } });
  }
}

function pump() {
  while (running < MAX_CONCURRENCY && queue.length > 0) {
    const jobId = queue.shift();
    running += 1;
    execute(jobId)
      .catch((err) => console.error('[JobRunner] 未捕获异常:', err.message))
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

async function createJob({ userId, type, providerKey, model, input }) {
  const jobId = uuidv4();
  await db.query(
    `INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json)
     VALUES (?, ?, ?, ?, ?, 'queued', 0, ?)`,
    [jobId, userId, type, providerKey, model, JSON.stringify(input || {})]
  );
  queue.push(jobId);
  setImmediate(pump);
  return jobId;
}

function subscribe(jobId, res) {
  if (!listeners.has(jobId)) listeners.set(jobId, new Set());
  listeners.get(jobId).add(res);
  return () => {
    const set = listeners.get(jobId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) listeners.delete(jobId);
  };
}

/** 服务重启后清理悬挂任务，避免永远 running */
async function recoverInterruptedJobs() {
  try {
    await db.query(
      "UPDATE kbit_jobs SET status='failed', error_code='SERVER_RESTART', error_message='服务重启，任务中断' WHERE status IN ('queued','running')"
    );
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[JobRunner] 悬挂任务清理失败:', err.message);
    }
  }
}

module.exports = { createJob, getJob, subscribe, emit, recoverInterruptedJobs, SUPPORTED_TYPES };
