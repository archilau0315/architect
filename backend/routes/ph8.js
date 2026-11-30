const express = require('express');
const router = express.Router();
const https = require('https');
const { v4: uuidv4 } = require('uuid');
const imageWatermarkService = require('../services/imageWatermarkService');
const { isVideoCreateRequest, validateVideoCreateRequest } = require('../services/videoCapabilities');

const isProduction = process.env.NODE_ENV === 'production';

// 是否记录请求体（生产环境默认关闭）
const LOG_REQUEST_BODY = !isProduction || process.env.PH8_LOG_BODY === 'true';

// 是否记录响应体（生产环境默认关闭）
const LOG_RESPONSE_BODY = !isProduction || process.env.PH8_LOG_RESPONSE === 'true';

// PH8 API Key - 从环境变量获取
const PH8_API_KEY = process.env.PH8_API_KEY;

// 计费逻辑统一由 services/ph8BillingService.js / ph8VideoBillingService.js 提供
// Billing logic lives in dedicated services; routes only orchestrate.
const ph8BillingService = require('../services/ph8BillingService');
const ph8ResponseBillingService = require('../services/ph8ResponseBillingService');
const ph8VideoBillingService = require('../services/ph8VideoBillingService');
const { getUserInfo } = ph8BillingService;

const {
  ph8Log,
  requireAuth,
  getRequestType,
  getModel,
  getUserId,
  decodeHtmlEntities,
  sanitizeForLog
} = require('../services/ph8RequestContext');

// 获取当前用户信息（包含等级）- 必须在通配符路由之前
router.get('/user-info', async (req, res) => {
  try {
    const userResult = await getUserId(req);
    const userId = userResult.userId;
    if (!userId) {
      return res.json({
        success: true,
        data: {
          nickname: '未知用户',
          email: '',
          tier: 'free'
        }
      });
    }
    
    const userInfo = await getUserInfo(userId);
    res.json({
      success: true,
      data: userInfo
    });
  } catch (err) {
    ph8Log.error('获取用户信息失败', { error: err.message });
    res.json({
      success: true,
      data: {
        nickname: '未知用户',
        email: '',
        tier: 'free'
      }
    });
  }
});

// 图像生成专用端点 - 支持 /images/generations 路径（用于 /api/ph8/openai/v1 挂载）
// [修复] ph8.co 只支持标准 /v1/images/generations 路径，不支持 /openai/v1/ 前缀
router.post('/images/generations', requireAuth, async (req, res) => {
  const targetHost = 'wellai.cc';
  const fullPath = '/v1/images/generations';
  const requestId = uuidv4();
  const startTime = Date.now();

  ph8Log.info('图像生成请求开始', {
    requestId,
    path: fullPath,
    apiKeySet: !!PH8_API_KEY
  });

  let bodyData = JSON.stringify(req.body);
  if (LOG_REQUEST_BODY) {
    ph8Log.debug('请求体', { body: sanitizeForLog(req.body, 100) });
  }

  // 余额预检：检查用户积分是否足以支付本次图片生成
  const imgUserResult = await getUserId(req);
  const imgUserId = imgUserResult.userId;
  const imgModel = getModel(req.body, '/v1/images/generations');

  if (imgUserId && imgUserId !== 'anonymous') {
    const quota = await ph8BillingService.checkQuota(imgUserId, imgModel, 'image');
    if (quota.reason === 'QUOTA_EXCEEDED') {
      return res.status(429).json({
        error: '配额不足',
        message: '今日积分已用完，请明天再来或充值积分',
        code: 'QUOTA_EXCEEDED'
      });
    }
    if (quota.reason === 'INSUFFICIENT_BALANCE') {
      ph8Log.warn('图片生成余额不足-预检拦截', {
        userId: quota.userId,
        model: imgModel,
        estimatedPoints: quota.estimatedPoints,
        totalAvailable: quota.totalAvailable
      });
      return res.status(429).json({
        error: '余额不足',
        message: `余额可能不足，本次操作预估需要 ${quota.estimatedPoints} 积分，当前剩余 ${quota.totalAvailable} 积分，请充值`,
        code: 'INSUFFICIENT_BALANCE',
        data: { estimatedPoints: quota.estimatedPoints, totalAvailable: quota.totalAvailable, model: imgModel }
      });
    }
    if (quota.reason === 'ERROR') {
      ph8Log.error('图片生成预检失败', { error: quota.error });
    }
  }

  const options = {
    hostname: targetHost,
    port: 443,
    path: fullPath,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(bodyData),
      'Authorization': 'Bearer ' + PH8_API_KEY
    }
  };

  ph8Log.debug('转发请求', { target: `https://${targetHost}${fullPath}` });

  const proxyReq = https.request(options, async (proxyRes) => {
    const contentType = proxyRes.headers['content-type'] || '';
    const isBinaryContent = contentType.includes('image') || contentType.includes('octet-stream');

    // [修复] 用 Promise 包裹数据收集，确保 'end' 事件绝不因 async await 延迟丢失
    const data = await new Promise((resolve, reject) => {
      let body = isBinaryContent ? Buffer.alloc(0) : '';
      proxyRes.on('data', (chunk) => {
        if (isBinaryContent) {
          body = Buffer.concat([body, chunk]);
        } else {
          body += chunk;
        }
      });
      proxyRes.on('end', () => resolve(body));
      proxyRes.on('error', (err) => reject(err));
    });

    const userResultImg = await getUserId(req);
    const userId = userResultImg.userId;
    let actualUserId = userId;
    let userInfo = { nickname: '未知用户', email: '' };

    try {
      if (userId) {
        userInfo = await getUserInfo(userId);
        actualUserId = userInfo.id || userId;
      }
    } catch (err) {
      ph8Log.error('获取用户信息失败', { error: err.message });
    }

    // 计费：记录用量并按最终费用扣减（逻辑见 services/ph8BillingService.js）
    const responseTime = Date.now() - startTime;
    await ph8BillingService.billImageGeneration({
      variant: 'legacy',
      requestId,
      proxyRes,
      data,
      isBinaryContent,
      bodyData,
      actualUserId,
      userInfo,
      responseTime,
      endpoint: fullPath,
      ipAddress: req.ip || req.connection.remoteAddress
    });

    res.setHeader('Content-Type', contentType || 'application/json');
    
    // [方案D安全修复] 后端统一处理水印
    // 只有在图片生成成功时才处理水印
    if (proxyRes.statusCode === 200 && userInfo && !isBinaryContent) {
      try {
        const responseJson = JSON.parse(data);
        // 检查是否是图片生成响应（包含 images 或 data 字段）
        if (responseJson.images || responseJson.data) {
          const processedResponse = await imageWatermarkService.processImage(responseJson, userInfo.tier);
          ph8Log.debug('openai/v1/images 水印处理完成', { 
            requestId, 
            userTier: userInfo.tier, 
            isDeveloper: imageWatermarkService.isDeveloper(userInfo.tier) 
          });
          res.status(proxyRes.statusCode).send(JSON.stringify(processedResponse));
          return; // 已发送响应，避免重复 send
        }
      } catch (e) {
        ph8Log.warn('图片水印处理失败，继续返回原图', { requestId, error: e.message });
      }
    }
    
    res.status(proxyRes.statusCode).send(data);
  });

  proxyReq.on('error', (err) => {
    ph8Log.error('图像生成请求失败', { error: err.message, requestId });
    res.status(502).json({ error: 'Proxy error', message: err.message });
  });

  proxyReq.setTimeout(300000, () => {
    ph8Log.error('图像生成请求超时', { requestId });
    proxyReq.destroy();
    res.status(504).json({ error: 'Gateway timeout' });
  });

  proxyReq.write(bodyData);
  proxyReq.end();
});

// 图像生成专用端点 - 支持 v1/images/generations 路径
router.post('/v1/images/generations', async (req, res) => {
  const targetHost = 'wellai.cc';
  const fullPath = '/v1/images/generations';
  const requestId = uuidv4();
  const startTime = Date.now();

  ph8Log.info('图像生成v1请求', { requestId, path: fullPath });

  const bodyData = JSON.stringify(req.body);
  if (LOG_REQUEST_BODY) {
    ph8Log.debug('请求体', { body: sanitizeForLog(req.body, 100) });
  }

  const options = {
    hostname: targetHost,
    port: 443,
    path: fullPath,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(bodyData),
      'Authorization': 'Bearer ' + PH8_API_KEY
    }
  };

  ph8Log.debug('转发请求', { target: `https://${targetHost}${fullPath}`, apiKeySet: !!PH8_API_KEY });

  const proxyReq = https.request(options, async (proxyRes) => {
    const contentType = proxyRes.headers['content-type'] || '';
    const isBinaryContent = contentType.includes('image') || contentType.includes('octet-stream');
    let data = isBinaryContent ? Buffer.alloc(0) : '';

    proxyRes.on('data', (chunk) => {
      if (isBinaryContent) {
        data = Buffer.concat([data, chunk]);
      } else {
        data += chunk;
      }
    });

    proxyRes.on('end', async () => {
      const responseTime = Date.now() - startTime;

      const userResult2 = await getUserId(req);
      const userId2 = userResult2.userId;
      let actualUserId2 = userId2;
      let userInfo2 = { nickname: '未知用户', email: '' };

      try {
        if (userId2) {
          userInfo2 = await getUserInfo(userId2);
          actualUserId2 = userInfo2.id || userId2;
        }
      } catch (err) {}

      await ph8BillingService.billImageGeneration({
        variant: 'v1',
        requestId,
        proxyRes,
        data,
        isBinaryContent,
        bodyData,
        actualUserId: actualUserId2,
        userInfo: userInfo2,
        responseTime,
        endpoint: fullPath,
        ipAddress: req.ip || req.connection.remoteAddress
      });

      res.setHeader('Content-Type', contentType || 'application/json');
      
      // [方案D安全修复] 后端统一处理水印
      if (proxyRes.statusCode === 200 && userInfo2 && !isBinaryContent) {
        try {
          const responseJson = JSON.parse(data);
          if (responseJson.images || responseJson.data) {
            const processedResponse = await imageWatermarkService.processImage(responseJson, userInfo2.tier);
            ph8Log.debug('v1/images 水印处理完成', { 
              requestId, 
              userTier: userInfo2.tier, 
              isDeveloper: imageWatermarkService.isDeveloper(userInfo2.tier) 
            });
            res.status(proxyRes.statusCode).send(JSON.stringify(processedResponse));
            return;
          }
        } catch (e) {
          ph8Log.warn('v1/images 水印处理失败', { requestId, error: e.message });
        }
      }
      
      res.status(proxyRes.statusCode).send(data);
    });
  });

  proxyReq.on('error', (err) => {
    ph8Log.error('图像生成请求失败', { error: err.message, requestId });
    res.status(502).json({ error: 'Proxy error', message: err.message });
  });

  proxyReq.setTimeout(300000, () => {
    ph8Log.error('图像生成请求超时', { requestId });
    proxyReq.destroy();
    res.status(504).json({ error: 'Gateway timeout' });
  });
  
  proxyReq.write(bodyData);
  proxyReq.end();
});

// PH8 代理路由（通配符，必须放在最后）
// [安全修复] 应用认证中间件，防止未授权调用付费AI服务
router.all('/*', requireAuth, async (req, res) => {
  const targetHost = 'wellai.cc';
  const targetPath = req.params[0] || '';
  let fullPath;
  
  // 处理 openai/v1 路径 — 去掉 openai/ 前缀，因为这是前端代理标记，不是 WellAI 实际路径
  if (targetPath.startsWith('openai/v1/')) {
    fullPath = '/v1/' + targetPath.substring('openai/v1/'.length);
  } else if (targetPath.startsWith('v1/')) {
    fullPath = '/' + targetPath;
  } else {
    fullPath = '/v1/' + targetPath;
  }
  
  const requestId = uuidv4();
  const startTime = Date.now();

  ph8Log.info('PH8代理请求', {
    requestId,
    method: req.method,
    path: fullPath,
    referer: (req.headers['referer'] || '').substring(0, 50)
  });

  if (LOG_REQUEST_BODY) {
    ph8Log.debug('请求头', { ua: (req.headers['user-agent'] || '').substring(0, 50) });
  }

  // 解码图片数据中的 HTML 实体（修复 &#x2F; 等编码问题）
  if (req.body && req.body.messages) {
    req.body.messages.forEach((msg) => {
      if (msg.content && Array.isArray(msg.content)) {
        msg.content.forEach((c) => {
          if (c.type === 'image_url' && c.image_url && c.image_url.url) {
            c.image_url.url = decodeHtmlEntities(c.image_url.url);
          }
        });
      }
    });
  }

  // 检查请求体中是否包含图片数据（调试用）
  if (LOG_REQUEST_BODY && req.body && req.body.messages) {
    const messages = req.body.messages;
    messages.forEach((msg, index) => {
      if (msg.content && Array.isArray(msg.content)) {
        const imageContents = msg.content.filter(c => c.type === 'image_url');
        if (imageContents.length > 0) {
          ph8Log.debug('消息包含图片', {
            msgIndex: index,
            imageCount: imageContents.length,
            firstImageLen: imageContents[0]?.image_url?.url?.length || 0
          });
        }
      }
    });
  }

  const bodyData = req.body ? JSON.stringify(req.body) : '';
  const userResult = await getUserId(req);
  const userId = userResult.userId;
  const rawUserIdValue = userResult.rawValue;
  const requestType = getRequestType(fullPath, req.body);
  const model = getModel(req.body, fullPath);

  // P0 4.1：服务端再次校验视频能力参数，不依赖前端限制
  if (isVideoCreateRequest(req.method, fullPath, req.body)) {
    const videoValidationError = validateVideoCreateRequest(req.body);
    if (videoValidationError) {
      ph8Log.warn('视频参数校验未通过', { requestId, code: videoValidationError.code });
      return res.status(400).json({
        error: {
          code: videoValidationError.code,
          message: videoValidationError.message,
          type: 'invalid_request_error'
        }
      });
    }
  }

  // 安全检查：匿名用户处理与额度控制
  if (userId === null || userId === 'anonymous') {
    ph8Log.warn('匿名请求', {
      requestId,
      path: fullPath,
      type: requestType,
      rawId: rawUserIdValue,
      ip: req.ip
    });

    if (req.method === 'POST') {
      ph8Log.warn('允许匿名POST请求', { requestId, path: fullPath });
    }
  }

  // 额度预检：已识别用户 - 积分不足时拦截请求
  if (userId && userId !== 'anonymous') {
    const quota = await ph8BillingService.checkQuota(userId, model, requestType);
    if (quota.reason === 'QUOTA_EXCEEDED') {
      ph8Log.warn('用户额度不足-请求已拦截', {
        userId: quota.userId,
        dailyUsed: quota.dailyUsed,
        dailyQuota: quota.dailyQuota,
        dailyRemaining: quota.dailyRemaining,
        totalPoints: quota.totalPoints,
        tier: quota.tier
      });
      return res.status(429).json({
        error: '配额不足',
        message: '今日积分已用完，请明天再来或充值积分',
        code: 'QUOTA_EXCEEDED',
        data: {
          dailyUsed: quota.dailyUsed,
          dailyQuota: quota.dailyQuota,
          dailyRemaining: quota.dailyRemaining,
          totalPoints: quota.totalPoints
        }
      });
    }
    if (quota.reason === 'INSUFFICIENT_BALANCE') {
      ph8Log.warn('余额不足-预检拦截', {
        userId: quota.userId,
        model: quota.model,
        requestType: quota.requestType,
        estimatedPoints: quota.estimatedPoints,
        estimatedCost: quota.estimatedCost,
        totalAvailable: quota.totalAvailable,
        source: quota.source
      });
      return res.status(429).json({
        error: '余额不足',
        message: `余额可能不足，本次操作预估需要 ${quota.estimatedPoints} 积分，当前剩余 ${quota.totalAvailable} 积分，请充值`,
        code: 'INSUFFICIENT_BALANCE',
        data: {
          estimatedPoints: quota.estimatedPoints,
          estimatedCost: quota.estimatedCost,
          totalAvailable: quota.totalAvailable,
          dailyRemaining: quota.dailyRemaining,
          totalPoints: quota.totalPoints,
          model: quota.model,
          source: quota.source
        }
      });
    }
    if (quota.reason === 'ERROR') {
      ph8Log.error('额度预检失败', { error: quota.error });
    }
  }
  
  const options = {
    hostname: targetHost,
    port: 443,
    path: fullPath,
    method: req.method,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(bodyData),
      'Authorization': 'Bearer ' + PH8_API_KEY
    }
  };
  
  const proxyReq = https.request(options, async (proxyRes) => {
    // 判断是否为二进制内容（视频/图片）
    const contentType = proxyRes.headers['content-type'] || '';
    const isBinaryContent = contentType.includes('video') || contentType.includes('image') || contentType.includes('octet-stream');
    
    // 使用 Buffer 处理二进制数据，字符串处理文本数据
    let data = isBinaryContent ? Buffer.alloc(0) : '';
    
    proxyRes.on('data', (chunk) => { 
      if (isBinaryContent) {
        data = Buffer.concat([data, chunk]);
      } else {
        data += chunk; 
      }
    });
    
    proxyRes.on('end', async () => {
      const responseTime = Date.now() - startTime;

      ph8Log.info('PH8响应', {
        requestId,
        status: proxyRes.statusCode,
        responseTime,
        contentType
      });

      if (LOG_RESPONSE_BODY && proxyRes.statusCode !== 200) {
        ph8Log.warn('错误响应详情', {
          body: String(data).substring(0, 500)
        });
      }

      res.setHeader('Content-Type', contentType || 'application/json');
      
      // [方案D安全修复] 后端统一处理图片水印
      // 只有在图片生成成功时才处理水印（非二进制内容）
      let processedData = data;
      let shouldProcessWatermark = false;
      let processedUserTier = 'free';
      
      if (proxyRes.statusCode === 200 && !isBinaryContent) {
        try {
          const isImageRequest = fullPath.includes('/images') && req.method === 'POST';
          if (isImageRequest) {
            const responseJson = JSON.parse(data);
            if (responseJson.images || responseJson.data) {
              // 获取用户等级
              processedUserTier = userInfo?.tier || 'free';
              shouldProcessWatermark = true;
            }
          }
        } catch (e) {
          // JSON解析失败，跳过水印处理
        }
      }
      
      if (shouldProcessWatermark) {
        try {
          const responseJson = JSON.parse(data);
          const processedResponse = await imageWatermarkService.processImage(responseJson, processedUserTier);
          processedData = JSON.stringify(processedResponse);
          res.setHeader('Content-Type', 'application/json');
          ph8Log.debug('通配符路由图片水印处理完成', { 
            requestId, 
            userTier: processedUserTier, 
            isDeveloper: imageWatermarkService.isDeveloper(processedUserTier) 
          });
        } catch (e) {
          ph8Log.warn('通配符路由图片水印处理失败', { requestId, error: e.message });
          processedData = data;
        }
      }
      
      res.status(proxyRes.statusCode).send(processedData);

      try {
        const isVideoGetRequest = fullPath.includes('/videos') && req.method === 'GET';
        const isVideoPostRequest = fullPath.includes('/videos') && req.method === 'POST';

        if (isVideoPostRequest && !isBinaryContent && proxyRes.statusCode === 200) {
          // 视频 POST（任务创建）：成功创建任务时立即计费
          try {
            const videoResp = JSON.parse(data);
            if (videoResp.id && (videoResp.status === 'queued' || videoResp.status === 'in_progress' || videoResp.status === 'completed')) {
              await ph8VideoBillingService.billVideoTaskCreated({
                requestId,
                bodyData,
                model,
                userId,
                fullPath,
                responseTime,
                ipAddress: req.ip || req.connection.remoteAddress,
                clientRequestIdHeader: req.headers['x-client-request-id'] || null,
                videoResp
              });
            }
          } catch (e) {
            ph8Log.error('视频POST计费异常', { error: e.message, requestId });
          }
          // 视频 POST 已单独计费，不再进入通用 JSON 记账，避免重复记录
          return;
        } else if (isVideoGetRequest && !isBinaryContent) {
          // 视频 GET（轮询完成）：按任务幂等结算（只补差额/退款）
          await ph8VideoBillingService.settleVideoCompletion({ requestId, fullPath, data, model, userId });
          return;
        } else if (isVideoGetRequest && isBinaryContent) {
          ph8Log.debug('跳过视频二进制下载记账', { requestId });
          return;
        }

        const isVideoResponse = fullPath.includes('/videos') && !isBinaryContent;

        if (!isBinaryContent) {
          const isJsonContent = contentType && contentType.includes('application/json');
          if (isJsonContent || isVideoResponse) {
            await ph8ResponseBillingService.billJsonResponse({
              requestId,
              fullPath,
              data,
              model,
              requestType,
              userId,
              rawUserIdValue,
              proxyRes,
              responseTime,
              ipAddress: req.ip || req.connection.remoteAddress,
              reqIp: req.ip,
              bodyData
            });
          } else {
            ph8Log.debug('非JSON响应，跳过Token记录', { requestId });
          }
        } else {
          ph8Log.debug('二进制响应，记录基本使用信息', { requestId });

          if (fullPath.includes('/videos') && req.method === 'GET') {
            ph8Log.debug('跳过视频二进制GET记账', { requestId, path: fullPath });
            return;
          }

          await ph8ResponseBillingService.billBinaryResponse({
            requestId,
            fullPath,
            data,
            model,
            requestType,
            userId,
            rawUserIdValue,
            proxyRes,
            responseTime,
            ipAddress: req.ip || req.connection.remoteAddress,
            reqIp: req.ip
          });
        }
      } catch (err) {
        ph8Log.error('记录Token使用失败', { error: err.message });
      }
    });
  });

  proxyReq.on('error', (err) => {
    ph8Log.error('PH8代理请求失败', { error: err.message, requestId });

    ph8ResponseBillingService.recordProxyError({
      userId,
      requestId,
      model,
      requestType,
      endpoint: fullPath,
      status: 'failed',
      errorMessage: err.message,
      responseTimeMs: Date.now() - startTime,
      ipAddress: req.ip || req.connection.remoteAddress
    });

    res.status(502).json({
      error: 'Proxy error',
      message: err.message,
      requestId: requestId
    });
  });

  proxyReq.setTimeout(300000, () => {
    ph8Log.error('PH8代理请求超时', { requestId });

    ph8ResponseBillingService.recordProxyError({
      userId,
      requestId,
      model,
      requestType,
      endpoint: fullPath,
      status: 'timeout',
      errorMessage: 'Request timeout',
      responseTimeMs: 300000,
      ipAddress: req.ip || req.connection.remoteAddress
    });

    res.status(504).json({
      error: 'Gateway timeout',
      message: 'The request to PH8 API timed out',
      requestId: requestId
    });
  });
  
  if (bodyData) proxyReq.write(bodyData);
  proxyReq.end();
});

module.exports = router;