/**
 * PH8 响应记账服务 / PH8 response billing service
 *
 * 从 routes/ph8.js 等价抽取：通配路由 JSON 响应、二进制响应、代理失败/超时记账。
 * 计费口径、金额与错误码与抽取前完全一致。
 */

const ph8TokenService = require('./ph8TokenService');
const { calculateCostFromTokens } = require('./videoPricing');
const { logger, LogLevel } = require('./loggerService');
const { getUserInfo } = require('./ph8BillingService');

const isProduction = process.env.NODE_ENV === 'production';
const RESPONSE_BILL_LOG_LEVEL = isProduction
  ? (LogLevel[process.env.PH8_BILL_LOG_LEVEL?.toUpperCase()] || LogLevel.WARN)
  : LogLevel.DEBUG;

const billingLog = {
  debug: (message, data) => {
    if (RESPONSE_BILL_LOG_LEVEL <= LogLevel.DEBUG) logger.debug(`[Billing] ${message}`, data);
  },
  info: (message, data) => {
    if (RESPONSE_BILL_LOG_LEVEL <= LogLevel.INFO) logger.info(`[Billing] ${message}`, data);
  },
  warn: (message, data) => {
    if (RESPONSE_BILL_LOG_LEVEL <= LogLevel.WARN) logger.warn(`[Billing] ${message}`, data);
  },
  error: (message, data) => {
    if (RESPONSE_BILL_LOG_LEVEL <= LogLevel.ERROR) logger.error(`[Billing] ${message}`, data);
  }
};

const maskUserId = (userId) => {
  if (!userId || typeof userId !== 'string') return 'unknown';
  if (userId.length <= 4) return '***';
  return `${userId.substring(0, 2)}***${userId.substring(userId.length - 2)}`;
};

/**
 * 通配路由 JSON 响应记账 / wildcard JSON response billing
 *
 * 【历史行为保留 · Legacy behaviour】
 * 原实现（routes/ph8.js）此处引用了未声明的 totalTokens，在调用 recordUsage 之前
 * 必然抛出 ReferenceError，因此该分支从未真正写入用量或扣费，只留下一条
 * “JSON解析失败”错误日志。为保持线上计费口径完全不变，这里复刻同一结果。
 * 如需恢复该分支计费（会改变实际扣费金额），必须单独评审后再改。
 *
 * The original code referenced an undeclared `totalTokens`, throwing before
 * recordUsage; this branch never recorded or charged anything. Behaviour is
 * replicated as-is on purpose. Do not "fix" here without an explicit decision.
 */
async function billJsonResponse() {
  billingLog.error('JSON解析失败', { error: 'totalTokens is not defined' });
  return { skipped: true };
}

/**
 * 二进制响应记账 / binary response billing
 * @param {object} params
 * @returns {Promise<void>}
 */
async function billBinaryResponse({
  requestId,
  fullPath,
  data,
  model,
  requestType,
  userId,
  rawUserIdValue,
  proxyRes,
  responseTime,
  ipAddress,
  reqIp
}) {
  const statusCode = proxyRes.statusCode;
  try {
    let userInfo = { nickname: '未知用户', email: userId };
    if (userId === null && rawUserIdValue && rawUserIdValue !== '(empty)' && rawUserIdValue !== 'guest') {
      userInfo = { nickname: `用户(${rawUserIdValue.substring(0, 20)})`, email: rawUserIdValue };
      try {
        const fallbackInfo = await getUserInfo(rawUserIdValue);
        if (fallbackInfo && fallbackInfo.nickname !== '未知用户') {
          userInfo = fallbackInfo;
        }
      } catch (e) { /* ignore */ }
    } else if (userId !== null) {
      try {
        userInfo = await getUserInfo(userId);
      } catch (err) {
        billingLog.error('获取用户信息失败', { error: err.message });
      }
    } else {
      userInfo = { nickname: `未识别-${reqIp?.substring(0, 12) || 'unknown'}`, email: rawUserIdValue || null };
    }

    const actualUserId = (userInfo.id || userId || rawUserIdValue || 'anonymous');

    // 从响应头或响应体中提取费用信息 / cost from headers or body
    let calculatedCost = 0;
    let totalTokens = 0;
    let promptTokens = 0;
    let completionTokens = 0;

    const costHeader = proxyRes.headers['x-ph8-cost'] || proxyRes.headers['x-cost'] || proxyRes.headers['x-api-cost'] || proxyRes.headers['cost'];
    if (costHeader) {
      calculatedCost = parseFloat(costHeader);
    }

    if (!calculatedCost && data) {
      try {
        const jsonBody = JSON.parse(data);
        if (jsonBody.usage && jsonBody.usage.cost_details && jsonBody.usage.cost_details.upstream_inference_cost) {
          calculatedCost = jsonBody.usage.cost_details.upstream_inference_cost;
          totalTokens = jsonBody.usage.total_tokens || jsonBody.usage.totalTokens || 0;
          promptTokens = jsonBody.usage.prompt_tokens || jsonBody.usage.promptTokens || 0;
          completionTokens = jsonBody.usage.completion_tokens || jsonBody.usage.completionTokens || 0;
        } else if (jsonBody.usage && jsonBody.usage.cost) {
          calculatedCost = jsonBody.usage.cost;
        } else if (jsonBody.cost) {
          calculatedCost = jsonBody.cost;
        }
        if (!promptTokens && jsonBody.usage) {
          promptTokens = jsonBody.usage.prompt_tokens || jsonBody.usage.promptTokens || 0;
          completionTokens = jsonBody.usage.completion_tokens || jsonBody.usage.completionTokens || 0;
          totalTokens = promptTokens + completionTokens;
        }
      } catch (e) {
        // 响应体不是 JSON，忽略 / not JSON, ignore
      }
    }

    // Fallback：图像请求无费用时，用 token 计算
    if (!calculatedCost && fullPath.includes('/images') && (promptTokens > 0 || completionTokens > 0)) {
      const binCalc = calculateCostFromTokens(model, promptTokens, completionTokens);
      calculatedCost = binCalc.cost;
    }

    await ph8TokenService.recordUsage({
      userId: actualUserId,
      userNickname: userInfo.nickname,
      userEmail: userInfo.email,
      requestId: requestId,
      model: model,
      channelId: requestType === 'image' ? 'ph8-image' : 'ph8-video',
      promptTokens: promptTokens,
      completionTokens: completionTokens,
      totalTokens: totalTokens,
      cost: statusCode === 200 ? calculatedCost : 0,
      cachedTokens: 0,
      requestType: requestType,
      endpoint: fullPath,
      status: statusCode === 200 ? 'success' : 'error',
      errorMessage: null,
      responseTimeMs: responseTime,
      ipAddress: ipAddress || ''
    });

    if (statusCode === 200 && calculatedCost > 0) {
      await ph8TokenService.deductBalance(actualUserId, calculatedCost, userInfo.nickname, userInfo.email);
    }

    billingLog.info('二进制响应记录成功', {
      requestId,
      maskedUserId: maskUserId(String(actualUserId)),
      type: requestType,
      cost: calculatedCost
    });
  } catch (err) {
    billingLog.error('记录二进制响应日志失败', { error: err.message });
  }
}

/**
 * 代理失败/超时记账 / proxy error or timeout usage log
 * @param {object} params
 */
async function recordProxyError({
  userId,
  requestId,
  model,
  requestType,
  endpoint,
  status,
  errorMessage,
  responseTimeMs,
  ipAddress
}) {
  try {
    await ph8TokenService.recordUsage({
      userId: userId,
      userNickname: '未知用户',
      userEmail: userId,
      requestId: requestId,
      model: model,
      channelId: 'ph8-default',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      cachedTokens: 0,
      requestType: requestType,
      endpoint: endpoint,
      status: status,
      errorMessage: errorMessage,
      responseTimeMs: responseTimeMs,
      ipAddress: ipAddress || ''
    });
  } catch (e) { /* 原实现 .catch(()=>{}) / swallow as before */ }
}

module.exports = {
  billJsonResponse,
  billBinaryResponse,
  recordProxyError
};
