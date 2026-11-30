/**
 * PH8 视频计费服务 / PH8 video billing service
 *
 * 从 routes/ph8.js 等价抽取：
 *  - 视频 POST（任务创建）预估扣费 + 使用日志 + 任务台账
 *  - 视频 GET（轮询完成）按真实用量幂等结算（只补差额/退款）
 *
 * 计费口径、金额、错误码、事务与幂等语义与抽取前完全一致。
 * Billing rules, amounts, error codes, transactions and idempotency are unchanged.
 */

const db = require('../db');
const ph8TokenService = require('./ph8TokenService');
const videoTaskService = require('./videoTaskService');
const { PH8_MODEL_PRICING, calculateCostFromTokens } = require('./videoPricing');
const { logger, LogLevel } = require('./loggerService');
const { extractUsage, getUserInfo } = require('./ph8BillingService');

const isProduction = process.env.NODE_ENV === 'production';
const VIDEO_BILL_LOG_LEVEL = isProduction
  ? (LogLevel[process.env.PH8_BILL_LOG_LEVEL?.toUpperCase()] || LogLevel.WARN)
  : LogLevel.DEBUG;

const billingLog = {
  debug: (message, data) => {
    if (VIDEO_BILL_LOG_LEVEL <= LogLevel.DEBUG) logger.debug(`[VideoBilling] ${message}`, data);
  },
  info: (message, data) => {
    if (VIDEO_BILL_LOG_LEVEL <= LogLevel.INFO) logger.info(`[VideoBilling] ${message}`, data);
  },
  warn: (message, data) => {
    if (VIDEO_BILL_LOG_LEVEL <= LogLevel.WARN) logger.warn(`[VideoBilling] ${message}`, data);
  },
  error: (message, data) => {
    if (VIDEO_BILL_LOG_LEVEL <= LogLevel.ERROR) logger.error(`[VideoBilling] ${message}`, data);
  }
};

const maskUserId = (userId) => {
  if (!userId || typeof userId !== 'string') return 'unknown';
  if (userId.length <= 4) return '***';
  return `${userId.substring(0, 2)}***${userId.substring(userId.length - 2)}`;
};

/**
 * 视频 POST（任务创建）计费 / bill a newly created video task
 *
 * 创建成功即按估算 token（input=0, output=50000）扣费，并把已扣金额回写到使用日志；
 * 完成时由 settleVideoCompletion 按真实用量补差额。收费口径与抽取前一致。
 *
 * @param {object} params
 * @param {object} params.videoResp - PH8 原始任务响应（需含 id/status）
 * @returns {Promise<{cost:number}>}
 */
async function billVideoTaskCreated({
  requestId,
  bodyData,
  model,
  userId,
  fullPath,
  responseTime,
  ipAddress,
  clientRequestIdHeader,
  videoResp
}) {
  billingLog.info('视频任务创建成功，执行计费', { requestId, videoId: videoResp.id, model });

  // 从请求体获取模型名（视频模型按固定单价计费）
  let videoModel = model;
  try { videoModel = JSON.parse(bodyData || '{}').model || model; } catch (e) { /* ignore */ }

  // 【关键修复】将 PH8 task ID 附加到 model_id 中，以便后续 GET 轮询能精确匹配 DB 记录
  // 原因: request_id 字段 VARCHAR(50)，UUID(36) + ::(2) + taskId(~25) = 63 超限！
  // 方案: 改存到 model_id 字段，格式 "modelName::ph8-task-id"（GET 端用 model_id LIKE 匹配）
  const videoModelWithTaskId = `${videoModel}::${videoResp.id}`;

  // 使用 PH8 官方定价计算视频费用（基于完整 Token 计算）
  // 根据 PH8 调用明细，视频模型的实际计费方式：
  //   - 输入 Token ≈ 0（当前固定，但可能变化）
  //   - 输出 Token = 50,000 ~ 100,000（根据视频复杂度）
  //   - 费用 = (inputPrice × inputTokens + outputPrice × outputTokens) / 1,000,000
  //
  // 示例（doubao-seedance-1-0-pro-fast, input=0.1, output=4.2）:
  //   - input=0, output=50000 → (0.1×0 + 4.2×50000)/1M = 0.21元 = 210积分
  //   - input=0, output=100000 → (0.1×0 + 4.2×100000)/1M = 0.42元 = 420积分
  //
  // POST 时无法知道实际 tokens，先用估算值（默认 input=0, output=50000）
  // GET 完成后用 PH8 返回的真实 token 数据更新并补扣差额
  let videoCost = 0;
  const videoPricing = PH8_MODEL_PRICING[videoModel];
  if (videoPricing) {
    const estimatedInputTokens = 0;
    const estimatedOutputTokens = 50000;
    videoCost = (videoPricing.inputPrice * estimatedInputTokens + videoPricing.outputPrice * estimatedOutputTokens) / 1000000;
    if (videoCost < 0.01) videoCost = 0.01;
  }
  billingLog.info('视频费用计算', { requestId, model: videoModel, cost: videoCost, source: videoPricing ? 'ph8-pricing-table' : 'no-pricing' });

  let vUserId = userId;
  let vUserInfo = { nickname: '未知用户', email: '' };
  try {
    if (userId) {
      vUserInfo = await getUserInfo(userId);
      vUserId = vUserInfo.id || userId;
    }
  } catch (e) { /* ignore */ }

  await ph8TokenService.recordUsage({
    userId: vUserId,
    userNickname: vUserInfo.nickname,
    userEmail: vUserInfo.email,
    requestId: requestId,  // 保持原始 UUID，不超长
    model: videoModelWithTaskId,  // 【关键】model_id 存 "modelName::taskId"，用于 GET 端匹配
    channelId: 'ph8-video',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 1,  // 用1表示"1次视频生成"
    cost: 0,  // 先记 0，扣费成功后再回写已扣金额；避免扣费失败却按已扣结算
    cachedTokens: 0,
    requestType: 'video',
    endpoint: fullPath,
    status: 'success',
    errorMessage: null,
    responseTimeMs: responseTime,
    ipAddress: ipAddress || ''
  });

  if (videoCost > 0) {
    try {
      const deducted = await ph8TokenService.deductBalance(vUserId, videoCost, vUserInfo.nickname, vUserInfo.email);
      if (deducted) {
        await ph8TokenService.markVideoCharged(requestId, videoCost);
        billingLog.info('视频预估扣费成功', { requestId, maskedUserId: maskUserId(String(vUserId)), cost: videoCost });
      } else {
        billingLog.error('视频预估扣费未成功，等待完成时按实际费用结算', { requestId, cost: videoCost });
      }
    } catch (deductErr) {
      billingLog.error('视频扣费失败', { error: deductErr.message });
    }
  }

  // P1-A：写入服务端任务台账（同一用户 + client_request_id 幂等）
  try {
    const ledgerBody = JSON.parse(bodyData || '{}');
    const clientRequestId = ledgerBody.client_request_id || ledgerBody.clientRequestId
      || clientRequestIdHeader || null;
    const ledger = await videoTaskService.createTask({
      userId: vUserId,
      clientRequestId,
      model: videoModel,
      prompt: typeof ledgerBody.prompt === 'string' ? ledgerBody.prompt.slice(0, 4000) : null,
      params: {
        duration: ledgerBody.duration,
        resolution: ledgerBody.resolution,
        ratio: ledgerBody.ratio,
        watermark: ledgerBody.watermark,
        camerafixed: ledgerBody.camerafixed,
        seed: ledgerBody.seed
      },
      assets: { imageCount: Array.isArray(ledgerBody.image) ? ledgerBody.image.length : (ledgerBody.image ? 1 : 0) }
    });
    if (ledger.task && !ledger.reused) {
      await videoTaskService.setUpstreamTask(ledger.task.taskId, videoResp.id, 'queued');
      await videoTaskService.attachUsageLog(ledger.task.taskId, requestId);
      billingLog.info('视频任务台账已记录', { requestId, taskId: ledger.task.taskId });
    } else if (ledger.reused) {
      billingLog.warn('重复提交命中已有任务台账，未覆盖上游任务', { requestId, taskId: ledger.task?.taskId });
    }
  } catch (ledgerErr) {
    billingLog.warn('视频任务台账写入失败(不影响生成)', { requestId, error: ledgerErr.message });
  }

  billingLog.info('视频POST计费完成', { requestId, cost: videoCost });
  return { cost: videoCost };
}

/**
 * 视频 GET（轮询）结算 / settle a polled video task
 *
 * 从 completed 响应中提取真实 usage，定位 POST 时写入的日志并按任务幂等结算
 * （只补差额或退款，不重复全额扣费）。同时同步任务台账状态。
 * 内部异常沿用原实现的“跳过记账”日志，不影响响应返回。
 *
 * @param {object} params
 * @returns {Promise<void>}
 */
async function settleVideoCompletion({ requestId, fullPath, data, model, userId }) {
  try {
    const videoStatusResp = JSON.parse(data);

    // 【关键修复】从请求路径中提取 PH8 task ID，用于匹配 POST 时创建的 DB 记录
    // 请求路径格式: /openai/v1/videos/{taskId} 或 /v1/videos/{taskId}
    const pathParts = fullPath.split('/videos/');
    const ph8TaskId = pathParts.length > 1 ? pathParts[1].split('/')[0].split('?')[0] : null;

    billingLog.info('视频GET响应详情', {
      requestId,
      ph8TaskId,
      status: videoStatusResp?.status,
      hasUsage: !!videoStatusResp?.usage,
      keys: Object.keys(videoStatusResp).join(',')
    });

    // P1-A：同步任务台账状态（失败不影响原有计费与响应）
    try {
      if (ph8TaskId && videoTaskService.mapUpstreamStatus(videoStatusResp?.status)) {
        await videoTaskService.updateByUpstream(ph8TaskId, {
          status: videoStatusResp.status,
          progress: typeof videoStatusResp.progress === 'number' ? videoStatusResp.progress : undefined,
          errorCode: videoStatusResp.error?.code || videoStatusResp.error_code || undefined,
          errorMessage: videoStatusResp.error?.message || videoStatusResp.error_message || undefined,
          resultUrl: videoStatusResp.status === 'completed' ? videoTaskService.extractResultUrl(videoStatusResp) : undefined,
          durationSeconds: videoStatusResp.duration || videoStatusResp.duration_seconds || undefined
        });
      }
    } catch (ledgerErr) {
      billingLog.warn('视频任务台账状态更新失败(不影响生成)', { requestId, error: ledgerErr.message });
    }

    // 【诊断】打印 completed 响应的关键字段，用于确认 PH8 返回的实际数据结构
    if (videoStatusResp.status === 'completed') {
      billingLog.info('视频completed响应原始数据(诊断)', {
        requestId,
        ph8TaskId,
        usage: JSON.stringify(videoStatusResp.usage || null),
        cost: videoStatusResp.cost,
        tokens: videoStatusResp.tokens || videoStatusResp.total_tokens,
        output: videoStatusResp.output ? { keys: Object.keys(videoStatusResp.output).join(','), usage: JSON.stringify(videoStatusResp.output.usage || null) } : null,
        results_count: Array.isArray(videoStatusResp.results) ? videoStatusResp.results.length : 0,
      });
    }

    if (videoStatusResp.status !== 'completed') {
      billingLog.debug('跳过视频GET记账(未完成)', { requestId, status: videoStatusResp?.status });
      return;
    }

    // 提取 PH8 返回的真实 usage/token 数据
    const videoUsage = extractUsage(videoStatusResp);
    billingLog.info('视频生成完成，extractUsage结果', {
      requestId, ph8TaskId,
      pTokens: videoUsage.promptTokens, cTokens: videoUsage.completionTokens,
      tTokens: videoUsage.totalTokens, cost: videoUsage.cost,
      ph8ModelName: videoUsage.modelName
    });

    // 放宽条件：只要响应是 completed 就尝试更新
    const shouldUpdate = videoUsage.totalTokens > 0 || videoUsage.cost > 0;

    // 如果 extractUsage 没提取到标准字段，尝试直接从响应体中获取非标准位置的数据
    let fallbackCost = videoUsage.cost;
    let fallbackTotalTokens = videoUsage.totalTokens;
    let fallbackPromptTokens = videoUsage.promptTokens;
    let fallbackCompletionTokens = videoUsage.completionTokens;

    if (!shouldUpdate) {
      fallbackCost = videoStatusResp.cost || videoStatusResp.price || videoStatusResp.charge ||
        videoStatusResp.total_cost || videoStatusResp.totalPrice || 0;
      fallbackTotalTokens = videoStatusResp.total_tokens || videoStatusResp.tokens || 0;
      fallbackPromptTokens = videoStatusResp.prompt_tokens || 0;
      fallbackCompletionTokens = videoStatusResp.completion_tokens || 0;

      if (!fallbackCost && videoStatusResp.output?.usage) {
        fallbackCost = videoStatusResp.output.usage.cost || videoStatusResp.output.usage.price || 0;
        fallbackTotalTokens = fallbackTotalTokens || videoStatusResp.output.usage.total_tokens || 0;
      }

      if (!fallbackCost && Array.isArray(videoStatusResp.results)) {
        for (const r of videoStatusResp.results) {
          if (r.usage) { fallbackCost = r.usage.cost || fallbackCost; break; }
          if (r.cost) { fallbackCost = r.cost; break; }
        }
      }

      billingLog.info('视频usage兜底提取', {
        requestId, ph8TaskId, fallbackCost, fallbackTotalTokens,
        fallbackPrompt: fallbackPromptTokens, fallbackCompletion: fallbackCompletionTokens
      });
    }

    // 【关键修复】用 ph8TaskId 或 videoStatusResp.id 匹配数据库记录（而非当前请求的 requestId）
    const matchTaskId = ph8TaskId || videoStatusResp.id || null;

    if (!((fallbackTotalTokens > 1) || (fallbackCost > 0) || matchTaskId)) {
      billingLog.info('视频completed响应无usage/cost数据，保持POST时估算值', { requestId });
      return;
    }

    try {
      let vUserId = userId;
      try {
        if (userId) {
          const vInfo = await getUserInfo(userId);
          vUserId = vInfo.id || userId;
        }
      } catch (e) { /* ignore */ }

      // 计算实际费用：优先使用兜底cost，再是 PH8 返回的 cost，最后用 token × 定价表
      let actualCost = fallbackCost || videoUsage.cost;
      if (!actualCost && (fallbackPromptTokens > 0 || fallbackCompletionTokens > 0)) {
        const tokenCalc = calculateCostFromTokens(model, fallbackPromptTokens, fallbackCompletionTokens);
        actualCost = tokenCalc.cost;
        billingLog.info('视频费用token补充计算', { requestId, model, calculatedCost: actualCost, source: tokenCalc.source });
      }

      const finalTotalTokens = fallbackTotalTokens || videoUsage.totalTokens || 1;

      // 提取 PH8 返回的真实模型名，用于更新 model_id
      const ph8RealModel = videoUsage.modelName || null;

      // 【P0 4.4】先定位 POST 时写入的日志，再按任务幂等结算（只补差额，不重复全额扣费）
      // POST 时将 taskId 存入 model_id 字段（格式 "modelName::taskId"），GET 端用 LIKE 精确匹配
      let targetLog = null;
      const logColumns = 'SELECT id, user_id, actual_cost, settled_at FROM kbit_usage_logs';

      if (matchTaskId) {
        const [rows] = await db.query(
          `${logColumns} WHERE feature = 'video_gen' AND model_id LIKE ? ORDER BY created_at DESC LIMIT 1`,
          [`%${matchTaskId}%`]
        );
        if (rows.length > 0) {
          targetLog = rows[0];
        } else if (vUserId) {
          billingLog.info('视频usage LIKE未命中，改用userId+时间匹配', { requestId, matchTaskId, vUserId });
          const [fallbackRows] = await db.query(
            `${logColumns} WHERE user_id = ? AND feature = 'video_gen' AND settled_at IS NULL ORDER BY created_at DESC LIMIT 1`,
            [vUserId]
          );
          if (fallbackRows.length > 0) targetLog = fallbackRows[0];
        }
      } else {
        const [rows] = await db.query(
          `${logColumns} WHERE request_id = ? AND feature = 'video_gen'`,
          [requestId]
        );
        if (rows.length > 0) targetLog = rows[0];
      }

      if (!targetLog) {
        billingLog.warn('视频usage未找到匹配记录(可能POST时未写入)', {
          requestId, matchTaskId, endpoint: fullPath
        });
        return;
      }

      // token 与真实模型名单独更新，金额由结算函数处理
      await db.query(
        `UPDATE kbit_usage_logs
         SET prompt_tokens = ?, completion_tokens = ?, total_tokens = ?, model_id = ?
         WHERE id = ?`,
        [fallbackPromptTokens, fallbackCompletionTokens, finalTotalTokens, ph8RealModel || model, targetLog.id]
      );

      const settleResult = await ph8TokenService.settleVideoUsage({
        logId: targetLog.id,
        userId: vUserId || targetLog.user_id,
        actualCost: actualCost || 0
      });
      billingLog.info('视频结算结果', { requestId, matchTaskId, logId: targetLog.id, ...settleResult });

      // P1-A：结算结果回写任务台账，便于逐任务对账
      try {
        await videoTaskService.markSettledByUpstream(matchTaskId, {
          actualCost,
          chargedCost: actualCost,
          settlementStatus: settleResult.settlementStatus || settleResult.status
        });
      } catch (ledgerErr) {
        billingLog.warn('视频任务台账结算回写失败', { requestId, error: ledgerErr.message });
      }
    } catch (updateErr) {
      billingLog.error('视频日志更新失败', { error: updateErr.message, requestId });
    }
  } catch (e) {
    billingLog.debug('跳过视频GET记账(解析失败)', { requestId, error: e.message });
  }
}

module.exports = {
  billVideoTaskCreated,
  settleVideoCompletion
};
