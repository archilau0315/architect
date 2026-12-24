/**
 * airun · 用量记账
 * 只写 Key 监控用量，任何异常都不影响任务本身的结果
 */
const keyUsage = require('../keyUsageService');

async function recordSuccess({ job, keyId, usage, latencyMs }) {
  try {
    await keyUsage.record({
      userId: job.user_id,
      keyId,
      providerKey: job.provider_key,
      ok: true,
      usage,
      latencyMs
    });
  } catch (err) {
    console.warn('[airun] 用量记录失败:', err.message);
  }
}

async function recordFailure({ job, keyId, latencyMs }) {
  if (!keyId) return;
  try {
    await keyUsage.record({
      userId: job.user_id,
      keyId,
      providerKey: job.provider_key,
      ok: false,
      usage: null,
      latencyMs
    });
  } catch (err) {
    console.warn('[airun] 失败用量记录失败:', err.message);
  }
}

module.exports = { recordSuccess, recordFailure };
