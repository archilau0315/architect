/**
 * Agnes API Key 池：多 Key 轮询、429 冷却换 Key、401/403 自动摘除。
 * Key 只从环境变量读取：优先 AGNES_API_KEYS（逗号分隔），兼容 AGNES_API_KEY。
 */

const { logger } = require('./loggerService');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BASE_COOLDOWN_MS = Number(process.env.AGNES_KEY_BASE_COOLDOWN_MS || 60000);
const MAX_COOLDOWN_MS = Number(process.env.AGNES_KEY_MAX_COOLDOWN_MS || 600000);
const WAIT_MS = Number(process.env.AGNES_KEY_WAIT_MS || 3000);

function createError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function maskKey(value) {
  if (!value) return 'empty';
  if (value.length <= 8) return '****';
  return `${value.slice(0, 4)}****${value.slice(-4)}`;
}

function parseKeys() {
  const raw = process.env.AGNES_API_KEYS || process.env.AGNES_API_KEY || '';
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const keys = parseKeys().map((value, index) => ({
  id: index + 1,
  value,
  masked: maskKey(value),
  inFlight: 0,
  cooldownUntil: 0,
  consecutive429: 0,
  invalid: false,
  lastUsedAt: 0
}));

function isHealthy(key, now = Date.now()) {
  return !key.invalid && key.cooldownUntil <= now;
}

/**
 * 取一个可用 Key：优先在途请求少、最近未使用的；
 * 如果全部在冷却且等待时间较短，短暂等待后再试。
 */
async function acquireKey() {
  if (keys.length === 0) {
    throw createError(503, 'AGNES_NOT_CONFIGURED', 'Agnes 服务未配置');
  }

  const deadline = Date.now() + WAIT_MS;
  while (true) {
    const now = Date.now();
    const available = keys.filter((key) => isHealthy(key, now));

    if (available.length > 0) {
      available.sort((a, b) => a.inFlight - b.inFlight || a.lastUsedAt - b.lastUsedAt);
      const key = available[0];
      key.inFlight += 1;
      key.lastUsedAt = Date.now();
      return key;
    }

    const usable = keys.filter((key) => !key.invalid);
    if (usable.length === 0) {
      throw createError(503, 'AGNES_AUTH_FAILED', 'Agnes 鉴权失败，请联系管理员');
    }

    const wait = Math.min(...usable.map((key) => key.cooldownUntil)) - now;
    if (now + wait > deadline) {
      const error = createError(503, 'AGNES_BUSY', 'Agnes 暂时繁忙，请稍后重试');
      error.retryAfterSec = Math.max(1, Math.ceil(wait / 1000));
      throw error;
    }

    await sleep(Math.max(wait, 50));
  }
}

function releaseKey(key) {
  if (!key) return;
  key.inFlight = Math.max(0, key.inFlight - 1);
}

function reportSuccess(key) {
  if (!key) return;
  key.consecutive429 = 0;
  key.cooldownUntil = 0;
}

function reportRateLimit(key) {
  if (!key) return;
  key.consecutive429 += 1;
  const cooldown = Math.min(
    BASE_COOLDOWN_MS * Math.pow(2, key.consecutive429 - 1),
    MAX_COOLDOWN_MS
  );
  key.cooldownUntil = Date.now() + cooldown;
  logger.warn('[AgnesKey] Key 触发限流，进入冷却', {
    keyId: key.id,
    masked: key.masked,
    cooldownMs: cooldown,
    consecutive429: key.consecutive429
  });
}

function reportAuthFailure(key) {
  if (!key) return;
  key.invalid = true;
  logger.error('[AgnesKey] Key 鉴权失败，已摘除', {
    keyId: key.id,
    masked: key.masked
  });
}

function getStatus() {
  const now = Date.now();
  const healthy = keys.filter((key) => isHealthy(key, now)).length;
  const cooling = keys.filter((key) => !key.invalid && key.cooldownUntil > now).length;
  const invalid = keys.filter((key) => key.invalid).length;

  return {
    total: keys.length,
    healthy,
    cooling,
    invalid,
    details: keys.map((key) => ({
      id: key.id,
      masked: key.masked,
      inFlight: key.inFlight,
      invalid: key.invalid,
      cooldownRemainingMs: Math.max(0, key.cooldownUntil - now)
    }))
  };
}

function size() {
  return keys.length;
}

module.exports = {
  acquireKey,
  releaseKey,
  reportSuccess,
  reportRateLimit,
  reportAuthFailure,
  getStatus,
  size
};
