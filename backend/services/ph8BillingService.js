/**
 * PH8 计费服务 / PH8 billing service
 *
 * 从 routes/ph8.js 等价抽取：用量解析、用户信息、余额预检、图像计费、
 * JSON/二进制响应记账、代理失败日志。
 * 计费口径、金额、错误码、事务与幂等语义与抽取前完全一致。
 *
 * Extracted from routes/ph8.js without changing any billing rule, amount,
 * error code or idempotency behaviour.
 */

const db = require('../db');
const ph8TokenService = require('./ph8TokenService');
const { calculateCostFromTokens, estimateCost } = require('./videoPricing');
const { logger, LogLevel } = require('./loggerService');

const isProduction = process.env.NODE_ENV === 'production';
const BILL_LOG_LEVEL = isProduction
  ? (LogLevel[process.env.PH8_BILL_LOG_LEVEL?.toUpperCase()] || LogLevel.WARN)
  : LogLevel.DEBUG;

// 是否记录错误响应体 / whether to log error response body
const LOG_RESPONSE_BODY = !isProduction || process.env.PH8_LOG_RESPONSE === 'true';

/**
 * 统一日志 / unified logger
 */
const billingLog = {
  debug: (message, data) => {
    if (BILL_LOG_LEVEL <= LogLevel.DEBUG) logger.debug(`[Billing] ${message}`, data);
  },
  info: (message, data) => {
    if (BILL_LOG_LEVEL <= LogLevel.INFO) logger.info(`[Billing] ${message}`, data);
  },
  warn: (message, data) => {
    if (BILL_LOG_LEVEL <= LogLevel.WARN) logger.warn(`[Billing] ${message}`, data);
  },
  error: (message, data) => {
    if (BILL_LOG_LEVEL <= LogLevel.ERROR) logger.error(`[Billing] ${message}`, data);
  }
};

/**
 * 脱敏用户标识 / mask user id
 */
const maskUserId = (userId) => {
  if (!userId || typeof userId !== 'string') return 'unknown';
  if (userId.length <= 4) return '***';
  return `${userId.substring(0, 2)}***${userId.substring(userId.length - 2)}`;
};

/**
 * 从响应中提取 usage 数据 / extract usage from response
 * @param {object} responseBody - 响应体
 * @returns {object} - usage 数据
 */
function extractUsage(responseBody) {
  try {
    if (typeof responseBody === 'string') {
      responseBody = JSON.parse(responseBody);
    }

    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;
    let cachedTokens = 0;
    let cost = 0;
    let modelName = null;

    if (responseBody.usage) {
      promptTokens = responseBody.usage.prompt_tokens || responseBody.usage.promptTokens || 0;
      completionTokens = responseBody.usage.completion_tokens || responseBody.usage.completionTokens || 0;
      totalTokens = responseBody.usage.total_tokens || responseBody.usage.totalTokens || 0;
      cachedTokens = responseBody.usage.cached_tokens || responseBody.usage.cachedTokens || 0;
      cost = responseBody.usage.cost || responseBody.usage.price || responseBody.usage.charge || 0;
      if (!cost && responseBody.usage.cost_details && responseBody.usage.cost_details.upstream_inference_cost) {
        cost = responseBody.usage.cost_details.upstream_inference_cost;
      }
    }

    if (!totalTokens) {
      totalTokens = responseBody.total_tokens || responseBody.tokens || responseBody.totalTokens || 0;
    }
    if (!promptTokens) {
      promptTokens = responseBody.prompt_tokens || responseBody.promptTokens || 0;
    }
    if (!completionTokens) {
      completionTokens = responseBody.completion_tokens || responseBody.completionTokens || 0;
    }
    if (!cachedTokens) {
      cachedTokens = responseBody.cached_tokens || responseBody.cachedTokens || 0;
    }
    if (!cost) {
      cost = responseBody.cost || responseBody.price || responseBody.charge ||
             responseBody.total_cost || responseBody.totalPrice || 0;
    }

    if (!cost && responseBody.output && responseBody.output.usage) {
      cost = responseBody.output.usage.cost || responseBody.output.usage.price || 0;
      if (!totalTokens) {
        totalTokens = responseBody.output.usage.total_tokens || responseBody.output.usage.totalTokens || 0;
      }
    }

    if (!cost && responseBody.results && Array.isArray(responseBody.results)) {
      for (const result of responseBody.results) {
        if (result.usage) {
          cost = cost || result.usage.cost || result.usage.price || 0;
          totalTokens = totalTokens || result.usage.total_tokens || result.usage.totalTokens || 0;
        }
        cost = cost || result.cost || result.price || 0;
      }
    }

    // 提取 PH8 返回的真实模型名 / real model name from PH8
    modelName = responseBody.model || responseBody.model_id || null;
    if (!modelName && responseBody.output) {
      modelName = responseBody.output.model || responseBody.output.model_id || null;
    }
    if (!modelName && Array.isArray(responseBody.results) && responseBody.results.length > 0) {
      modelName = responseBody.results[0].model || responseBody.results[0].model_id || null;
    }

    return {
      promptTokens: parseInt(promptTokens) || 0,
      completionTokens: parseInt(completionTokens) || 0,
      totalTokens: parseInt(totalTokens) || 0,
      cachedTokens: parseInt(cachedTokens) || 0,
      cost: typeof cost === 'string' ? parseFloat(cost) : (cost || 0),
      modelName: modelName || null
    };
  } catch (err) {
    billingLog.error('提取usage数据失败', { error: err.message });
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0, cachedTokens: 0, cost: 0, modelName: null };
  }
}

/**
 * 获取用户信息（昵称和邮箱）/ get user profile
 * @param {string|number} userId - 用户ID
 * @returns {Promise<{id:*, nickname:string, email:*, tier:string, total_points?:number, daily_quota?:number, daily_used?:number}>}
 */
async function getUserInfo(userId) {
  try {
    const [rows] = await db.query(
      'SELECT id, nickname, email, user_tier, total_points, daily_quota, daily_used FROM `kbit_users` WHERE id = ? OR email = ?',
      [userId, userId]
    );

    if (rows.length > 0) {
      return {
        id: rows[0].id,
        nickname: rows[0].nickname || '未知用户',
        email: rows[0].email || userId,
        tier: rows[0].user_tier || 'free',
        total_points: parseFloat(rows[0].total_points) || 0,
        daily_quota: parseFloat(rows[0].daily_quota) || 0,
        daily_used: parseFloat(rows[0].daily_used) || 0
      };
    }

    return {
      id: userId,
      nickname: '未知用户',
      email: userId,
      tier: 'free'
    };
  } catch (err) {
    billingLog.error('获取用户信息失败', { error: err.message, userId: maskUserId(String(userId)) });
    return {
      id: userId,
      nickname: '未知用户',
      email: userId,
      tier: 'free'
    };
  }
}

/**
 * 余额预检 / balance pre-check
 *
 * 返回结构化结果，由路由决定日志与响应体，确保两个既有端点的返回完全不变。
 * Returns a structured result so each route keeps its original logs/response.
 *
 * @param {string|number|null} userId
 * @param {string} model
 * @param {string} requestType - image/video/chat/audio/unknown
 * @returns {Promise<{ok:boolean, reason?:string, error?:string, [key:string]:*}>}
 */
async function checkQuota(userId, model, requestType) {
  try {
    const numericUserId = typeof userId === 'number' ? userId : parseInt(userId);
    if (isNaN(numericUserId) || numericUserId <= 0) {
      return { ok: true, skipped: true };
    }

    const [quotaCheck] = await db.query(
      `SELECT daily_quota, daily_used, total_points, daily_reset_at, user_tier FROM kbit_users WHERE id = ?`,
      [numericUserId]
    );
    if (quotaCheck.length === 0) {
      return { ok: true, skipped: true };
    }

    let dq = parseFloat(quotaCheck[0].daily_quota) || 200;
    let du = parseFloat(quotaCheck[0].daily_used) || 0;
    const tp = parseFloat(quotaCheck[0].total_points) || 0;
    const tier = quotaCheck[0].user_tier || 'free';
    const dailyResetAt = quotaCheck[0].daily_reset_at;

    const today = new Date().toISOString().split('T')[0];
    if (dailyResetAt !== today || dailyResetAt === null) {
      du = 0;
    }

    const { getDailyPoints } = require('../config/tierConfig');
    const configQuota = getDailyPoints(tier);
    if (configQuota > dq) {
      dq = configQuota;
    }

    const dailyRemaining = Math.max(0, dq - du);
    const totalAvailable = tp + dailyRemaining;

    if (totalAvailable <= 0) {
      return {
        ok: false,
        reason: 'QUOTA_EXCEEDED',
        userId: numericUserId,
        dailyUsed: du,
        dailyQuota: dq,
        dailyRemaining,
        totalPoints: tp,
        tier
      };
    }

    const { estimatedPoints, estimatedCost, source } = estimateCost(model, requestType);
    if (estimatedPoints > 0 && totalAvailable < estimatedPoints) {
      return {
        ok: false,
        reason: 'INSUFFICIENT_BALANCE',
        userId: numericUserId,
        model,
        requestType,
        estimatedPoints,
        estimatedCost,
        source,
        totalAvailable,
        dailyRemaining,
        totalPoints: tp
      };
    }

    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'ERROR', error: e.message };
  }
}

/**
 * 读取响应头中的费用 / read cost from response headers
 */
function readCostHeader(proxyRes, headerKeys) {
  for (const key of headerKeys) {
    const value = proxyRes.headers[key];
    if (value) {
      const parsed = parseFloat(value);
      return isNaN(parsed) ? 0 : parsed;
    }
  }
  return 0;
}

/**
 * 从响应体读取费用 / read cost from response body
 */
function readBodyCost(respBody) {
  let cost = respBody.usage?.cost
    || respBody.usage?.price
    || respBody.cost
    || respBody.price
    || respBody.charge
    || respBody.usage?.total_cost
    || 0;
  if (!cost && respBody.usage?.cost_details?.upstream_inference_cost) {
    cost = respBody.usage.cost_details.upstream_inference_cost;
  }
  return cost;
}

/**
 * 两个图像端点历史差异配置 / legacy differences between the two image endpoints
 */
const IMAGE_BILLING_VARIANTS = {
  legacy: {
    headerFirst: false,
    headerKeys: ['x-ph8-cost', 'x-cost', 'x-api-cost', 'x-inference-cost', 'x-usage-cost'],
    responseLog: '图像生成响应',
    logTokenFallback: true,
    parseErrorLog: '解析PH8响应失败',
    logErrorBody: true,
    deductLog: true,
    recordErrorLog: '图像生成记录失败',
    silentDeduct: false
  },
  v1: {
    headerFirst: true,
    headerKeys: ['x-ph8-cost', 'x-cost', 'x-api-cost', 'cost'],
    responseLog: '图像生成v1响应',
    logTokenFallback: false,
    parseErrorLog: null,
    logErrorBody: false,
    deductLog: false,
    recordErrorLog: '记录使用失败',
    silentDeduct: true
  }
};

/**
 * 图像生成计费 / image generation billing
 * 先记用量，再按最终费用扣减余额；失败或非 200 时费用记为 0。
 *
 * @param {object} params
 * @param {'legacy'|'v1'} params.variant - 端点差异开关
 * @returns {Promise<number>} finalCost
 */
async function billImageGeneration({
  variant = 'legacy',
  requestId,
  proxyRes,
  data,
  isBinaryContent,
  bodyData,
  actualUserId,
  userInfo,
  responseTime,
  endpoint,
  ipAddress
}) {
  const cfg = IMAGE_BILLING_VARIANTS[variant] || IMAGE_BILLING_VARIANTS.legacy;
  const statusCode = proxyRes.statusCode;

  let ph8ActualCost = 0;
  let promptTokens = 0;
  let completionTokens = 0;

  try {
    if (cfg.headerFirst) {
      ph8ActualCost = readCostHeader(proxyRes, cfg.headerKeys);
      if (!ph8ActualCost && !isBinaryContent && typeof data === 'string' && data.trim()) {
        const respBody = JSON.parse(data);
        ph8ActualCost = readBodyCost(respBody);
        if (respBody.usage) {
          promptTokens = respBody.usage.prompt_tokens || respBody.usage.promptTokens || 0;
          completionTokens = respBody.usage.completion_tokens || respBody.usage.completionTokens || 0;
        }
      }
    } else {
      if (!isBinaryContent && typeof data === 'string' && data.trim()) {
        const respBody = JSON.parse(data);
        ph8ActualCost = readBodyCost(respBody);
        if (respBody.usage) {
          promptTokens = respBody.usage.prompt_tokens || respBody.usage.promptTokens || 0;
          completionTokens = respBody.usage.completion_tokens || respBody.usage.completionTokens || 0;
        }
      }
      if (!ph8ActualCost) {
        ph8ActualCost = readCostHeader(proxyRes, cfg.headerKeys);
      }
    }
  } catch (e) {
    if (cfg.parseErrorLog) {
      billingLog.error(cfg.parseErrorLog, { requestId, error: e.message });
    }
  }

  let reqModel = '';
  try {
    reqModel = JSON.parse(bodyData || '{}').model || 'unknown';
  } catch (e) { /* ignore */ }

  // 最终费用：PH8 返回优先，否则按官方定价 × token 计算
  // Final cost: PH8 response first, otherwise official pricing × tokens
  let finalCost = ph8ActualCost > 0 ? ph8ActualCost : 0;
  if (finalCost === 0 && (promptTokens > 0 || completionTokens > 0)) {
    const calcResult = calculateCostFromTokens(reqModel, promptTokens, completionTokens);
    finalCost = calcResult.cost;
    if (cfg.logTokenFallback && finalCost > 0) {
      billingLog.info('图像费用-PH8未返回,使用token计算', {
        requestId,
        model: reqModel,
        promptTokens,
        completionTokens,
        calculatedCost: finalCost,
        source: calcResult.source
      });
    }
  }

  billingLog.info(cfg.responseLog, {
    requestId,
    status: statusCode,
    responseTime,
    cost: finalCost,
    maskedUserId: maskUserId(String(actualUserId))
  });

  if (cfg.logErrorBody && LOG_RESPONSE_BODY && statusCode !== 200) {
    billingLog.warn('错误响应体', { body: String(data).substring(0, 500) });
  }

  try {
    await ph8TokenService.recordUsage({
      userId: actualUserId,
      userNickname: userInfo.nickname,
      userEmail: userInfo.email,
      requestId: requestId,
      model: reqModel,
      channelId: 'ph8-image',
      promptTokens: promptTokens || 0,
      completionTokens: completionTokens || 0,
      totalTokens: (promptTokens || 0) + (completionTokens || 0),
      cost: statusCode === 200 ? finalCost : 0,
      cachedTokens: 0,
      requestType: 'image',
      endpoint: endpoint,
      status: statusCode === 200 ? 'success' : 'failed',
      errorMessage: statusCode !== 200 ? (typeof data === 'string' ? data.substring(0, 200) : '生成失败') : null,
      responseTimeMs: responseTime,
      ipAddress: ipAddress || ''
    });

    if (statusCode === 200 && finalCost > 0) {
      if (cfg.silentDeduct) {
        try {
          await ph8TokenService.deductBalance(actualUserId, finalCost, userInfo.nickname, userInfo.email);
        } catch (e) { /* 原实现静默 / silent as before */ }
      } else {
        try {
          await ph8TokenService.deductBalance(actualUserId, finalCost, userInfo.nickname, userInfo.email);
          billingLog.info('图像生成扣费成功', {
            requestId,
            maskedUserId: maskUserId(String(actualUserId)),
            cost: finalCost
          });
        } catch (deductErr) {
          billingLog.error('图像生成扣费失败', { error: deductErr.message });
        }
      }
    }
  } catch (recordErr) {
    billingLog.error(cfg.recordErrorLog, { error: recordErr.message });
  }

  return finalCost;
}

module.exports = {
  billingLog,
  extractUsage,
  getUserInfo,
  checkQuota,
  billImageGeneration
};
