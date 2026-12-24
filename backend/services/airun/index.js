/**
 * airun · 统一 AI 运行内核
 *
 * 一次任务固定五步：装配输入 → 判断本地/厂商执行 → 出口校验 → 执行 → 落库与广播。
 * 队列、并发、超时看门狗仍由 services/jobRunner.js 负责，这里只管"一个任务怎么跑完"。
 */
const db = require('../../db');
const egress = require('../egressGateway');
const { decrypt } = require('../keyVault');
const providerRegistry = require('../providerRegistry');
const { cancels, timeouts, MAX_ATTEMPTS, parseJson, updateJob, getJob } = require('./lifecycle');
const { emit } = require('./progress');
const {
  applyKnowledge,
  applyDesignLanguage,
  applyReferenceAssets,
  applyAgent,
  jobScopeSummary
} = require('./input');
const usageBook = require('./usage');
const textExecutor = require('./executors/text');
const imageExecutor = require('./executors/image');
const videoExecutor = require('./executors/video');
const localExecutor = require('./executors/local');
const redrawExecutor = require('./executors/redraw');

const LOCAL_TYPES = ['ppt', 'html', 'video_merge'];
const SUPPORTED_TYPES = ['chat', 'image', 'video', 'ppt', 'html', 'video_merge', 'knowledge_import', 'redraw'];
const EXECUTORS = { chat: textExecutor, image: imageExecutor, video: videoExecutor, redraw: redrawExecutor };

/** 平台试用厂商（如 Agnes）用服务器 Key；OpenRouter 允许 env 兜底 */
async function resolveApiKey(job, input, provider) {
  if (provider.platform) return null;
  const envKey = provider.key === 'openrouter' ? process.env.OPENROUTER_API_KEY : '';
  if (envKey && !input.keyId) return envKey;

  const [keyRows] = await db.query(
    'SELECT * FROM kbit_user_api_keys WHERE id = ? AND user_id = ? LIMIT 1',
    [input.keyId, job.user_id]
  );
  if (keyRows.length === 0) {
    throw Object.assign(new Error('未找到可用的密钥'), { code: 'KEY_NOT_CONFIGURED' });
  }
  return decrypt({
    cipher: keyRows[0].key_cipher,
    iv: keyRows[0].key_iv,
    tag: keyRows[0].key_tag
  });
}

/** 记账用的 Key：env 兜底时记 0（代表服务端 Key） */
function usageKeyId(input, provider) {
  return input.keyId || (provider.key === 'openrouter' && process.env.OPENROUTER_API_KEY ? 0 : null);
}

async function completeLocal(jobId, result) {
  await updateJob(jobId, {
    status: 'succeeded',
    progress: 100,
    output_json: JSON.stringify(result),
    cost_json: JSON.stringify({ usage: null, billing: 'local' }),
    finished_at: new Date()
  });
  emit(jobId, 'done', { jobId, status: 'succeeded', progress: 100, output: result });
}

async function runInner(jobId) {
  const job = await getJob(jobId);
  if (!job || job.status !== 'queued') return;
  timeouts.delete(jobId);
  const startedAt = Date.now();
  let modelCallId = null;

  if (cancels.has(jobId)) {
    cancels.delete(jobId);
    return;
  }

  const attempts = Number(job.attempts || 0);
  if (attempts >= MAX_ATTEMPTS) {
    await updateJob(jobId, {
      status: 'failed',
      error_code: 'MAX_ATTEMPTS',
      error_message: '重试次数已用尽',
      finished_at: new Date()
    });
    emit(jobId, 'failed', { jobId, status: 'failed', error: { code: 'MAX_ATTEMPTS', message: '重试次数已用尽' } });
    return;
  }

  try {
    await updateJob(jobId, { attempts: attempts + 1 });
  } catch {
    /* 未迁移 attempts 列时忽略 */
  }

  await updateJob(jobId, { status: 'running', progress: 5, started_at: new Date() });
  emit(jobId, 'progress', { jobId, status: 'running', progress: 5 });

  try {
    const parsedInput = parseJson(job.input_json, {});
    // 先定"谁来做"，再按项目叠加参考资产与设计语言，最后按岗位注入知识技能
    const input = await applyKnowledge(
      job,
      await applyReferenceAssets(job, await applyDesignLanguage(job, await applyAgent(job, parsedInput)))
    );
    if (!SUPPORTED_TYPES.includes(job.type)) {
      throw Object.assign(new Error('该任务类型暂未开放'), { code: 'NOT_IMPLEMENTED' });
    }

    // 本地目录导入（不走厂商与密钥）
    if (job.type === 'knowledge_import') {
      const result = await localExecutor.runKnowledgeImport(job, input);
      if (cancels.has(jobId) || timeouts.has(jobId)) {
        cancels.delete(jobId);
        timeouts.delete(jobId);
        return;
      }
      await completeLocal(jobId, result);
      return;
    }

    // PPT / HTML / 视频合并属本地导出，不需要上游密钥与厂商
    if (LOCAL_TYPES.includes(job.type)) {
      emit(jobId, 'progress', { jobId, status: 'running', progress: 50 });
      await updateJob(jobId, { progress: 50 });
      const result = await localExecutor.runLocal(job, input);
      if (cancels.has(jobId) || timeouts.has(jobId)) {
        cancels.delete(jobId);
        timeouts.delete(jobId);
        return;
      }
      await completeLocal(jobId, result);
      return;
    }

    const provider = await providerRegistry.getProvider(job.provider_key, job.user_id);
    if (!provider) {
      throw Object.assign(new Error('厂商不存在'), { code: 'PROVIDER_NOT_FOUND' });
    }
    const apiKey = await resolveApiKey(job, input, provider);

    const purpose = job.type;
    const scopeSummary = jobScopeSummary(job.type, input, job.model);
    const gate = await egress.assertEgress(job.user_id, {
      projectId: input.projectId || null,
      purpose,
      provider: provider.key,
      model: job.model,
      scopeSummary
    });
    modelCallId = await egress.startModelCall(job.user_id, {
      projectId: input.projectId || null,
      purpose,
      provider: provider.key,
      model: job.model,
      consentId: gate.consentId,
      inputSummary: scopeSummary
    });

    emit(jobId, 'progress', { jobId, status: 'running', progress: 30 });
    await updateJob(jobId, { progress: 30 });

    const executor = EXECUTORS[job.type];
    const { output, usage } = await executor.run(job, input, provider, apiKey);

    if (cancels.has(jobId)) {
      const wasTimeout = timeouts.has(jobId);
      cancels.delete(jobId);
      timeouts.delete(jobId);
      if (wasTimeout) {
        await egress.finishModelCall(modelCallId, { status: 'failed', errorCode: 'JOB_TIMEOUT', errorMessage: '任务运行超时，已终止' });
        return;
      }
      throw Object.assign(new Error('任务已取消'), { code: 'CANCELLED' });
    }

    await egress.finishModelCall(modelCallId, { status: 'succeeded', outputRef: { type: job.type }, usage });

    await updateJob(jobId, {
      status: 'succeeded',
      progress: 100,
      output_json: JSON.stringify(output),
      cost_json: JSON.stringify({ usage, billing: 'byok' }),
      finished_at: new Date()
    });

    // 监控：记录该 Key 的本次用量（失败不影响任务结果）
    await usageBook.recordSuccess({
      job,
      keyId: usageKeyId(input, provider),
      usage,
      latencyMs: Date.now() - startedAt
    });

    emit(jobId, 'done', { jobId, status: 'succeeded', progress: 100, output });
  } catch (err) {
    const code = err.code || 'JOB_FAILED';
    const timedOut = timeouts.has(jobId);
    if (modelCallId) {
      await egress.finishModelCall(modelCallId, {
        status: 'failed',
        errorCode: timedOut ? 'JOB_TIMEOUT' : code,
        errorMessage: timedOut ? '任务运行超时，已终止' : err.message
      });
    }
    if (timedOut) {
      timeouts.delete(jobId);
      cancels.delete(jobId);
      return;
    }

    if (code === 'CANCELLED' || cancels.has(jobId)) {
      cancels.delete(jobId);
      try {
        await updateJob(jobId, {
          status: 'cancelled',
          error_code: 'CANCELLED',
          error_message: '用户取消',
          finished_at: new Date()
        });
      } catch {
        /* 忽略状态写入失败 */
      }
      emit(jobId, 'failed', { jobId, status: 'cancelled', error: { code: 'CANCELLED', message: '用户取消' } });
      return;
    }

    const message = String(err.message || '任务执行失败').slice(0, 500);
    console.error(`[airun] 任务失败 ${jobId} [${code}]: ${message}`);
    try {
      await updateJob(jobId, {
        status: 'failed',
        error_code: code,
        error_message: message,
        finished_at: new Date()
      });
    } catch (dbErr) {
      console.error('[airun] 写入失败状态出错:', dbErr.message);
    }

    // 监控：失败也计入请求数与错误数
    await usageBook.recordFailure({
      job,
      keyId: parseJson(job.input_json, {}).keyId,
      latencyMs: Date.now() - startedAt
    });

    emit(jobId, 'failed', { jobId, status: 'failed', error: { code, message } });
  }
}

module.exports = {
  runInner,
  SUPPORTED_TYPES,
  LOCAL_TYPES,
  resolveApiKey,
  jobScopeSummary
};
