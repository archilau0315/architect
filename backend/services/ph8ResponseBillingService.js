/**
 * PH8 响应记账服务 / PH8 response billing service
 *
 * 从 routes/ph8.js 等价抽取：通配路由 JSON 响应、二进制响应、代理失败/超时记账。
 * 计费口径、金额与错误码与抽取前完全一致。
 */

const ph8TokenService = require('./ph8TokenService');
const { calculateCostFromTokens } = require('./videoPricing');
const { logger, LogLevel } = require('./loggerService');
const { getUserInfo, extractUsage } = require('./ph8BillingService');
const { sanitizeForLog } = require('./ph8RequestContext');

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
 * 【已修复】原实现引用了未声明的 totalTokens，导致该分支在 recordUsage 前必然抛
 * ReferenceError，实际从未记账/扣费。现改为使用 extractUsage 解析出的 usage.totalTokens，
 * 恢复设计行为：先写用量日志，再按费用扣减余额。
 *
 * Fixed: the original code referenced an undeclared `totalTokens`, so this branch
 * always threw before recordUsage and never recorded or charged anything.
 * It now uses `usage.totalTokens` and works as originally designed.
 */
async function billJsonResponse({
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
  reqIp,
  bodyData
}) {
  try {
    const responseBody = JSON.parse(data);
    const usage = extractUsage(responseBody);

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

    let calculatedCost = usage.cost;
    if (calculatedCost && typeof calculatedCost === 'string') {
      calculatedCost = parseFloat(calculatedCost);
    }
    // Fallback：PH8 未返回费用时（图像/视频），用 token × 官方定价计算
    if (!calculatedCost && fullPath.includes('/images') && (usage.promptTokens > 0 || usage.completionTokens > 0)) {
      const imgCalc = calculateCostFromTokens(model, usage.promptTokens, usage.completionTokens);
      calculatedCost = imgCalc.cost;
      if (calculatedCost > 0) {
        billingLog.info('通配路由-图像费用token计算', { requestId, model, calculatedCost, source: imgCalc.source });
      }
    }

    await ph8TokenService.recordUsage({
      userId: actualUserId,
      userNickname: userInfo.nickname,
      userEmail: userInfo.email,
      requestId: responseBody.id || requestId,
      model: model,
      channelId: 'ph8-default',
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      cost: calculatedCost,
      cachedTokens: usage.cachedTokens,
      requestType: requestType,
      endpoint: fullPath,
      status: proxyRes.statusCode === 200 ? 'success' : 'failed',
      errorMessage: responseBody.error?.message || null,
      responseTimeMs: responseTime,
      ipAddress: ipAddress || ''
    });

    if (calculatedCost > 0) {
      await ph8TokenService.deductBalance(actualUserId, calculatedCost, userInfo.nickname, userInfo.email);
    }

    billingLog.info('Token记录成功', {
      requestId,
      maskedUserId: maskUserId(String(actualUserId)),
      prompt: usage.promptTokens,
      completion: usage.completionTokens,
      cost: calculatedCost,
      type: requestType
    });

    if (calculatedCost === 0 && proxyRes.statusCode === 200) {
      billingLog.warn('请求成功但未找到费用数据', {
        requestId,
        maskedUserId: maskUserId(String(actualUserId)),
        responsePreview: JSON.stringify(responseBody).substring(0, 200)
      });
    }

    try {
      await ph8TokenService.logApiCall({
        userId: userId,
        userNickname: userInfo.nickname,
        userEmail: userInfo.email,
        endpoint: fullPath,
        requestBody: sanitizeForLog(JSON.parse(bodyData || '{}'), 200),
        responseBody: sanitizeForLog(responseBody || {}, 200),
        statusCode: proxyRes.statusCode
      });
    } catch (err) {
      billingLog.error('记录API日志失败', { error: err.message });
    }
  } catch (jsonErr) {
    billingLog.error('JSON解析失败', { error: jsonErr.message });
  }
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
