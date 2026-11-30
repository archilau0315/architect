const express = require('express');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const db = require('../db');
const agnesService = require('../services/agnesService');
const trialQuota = require('../services/trialQuotaService');
const { agnesImageQueue, agnesVideoQueue } = require('../services/taskQueueService');
const { recordUsage } = require('../services/ph8TokenService');
const { logger } = require('../services/loggerService');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'default-secret-key';
const TRIAL_ENABLED = String(process.env.AGNES_ENABLED || 'false').toLowerCase() === 'true';

function parseSessionToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim().startsWith('{')
    ? raw
    : Buffer.from(raw, 'base64').toString('utf-8');
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === 'object' ? parsed : null;
}

/**
 * 试用通道要求真实登录用户：JWT 或前端 session token，且必须在用户表中存在。
 */
async function requireTrialUser(req, res, next) {
  try {
    let userId = null;
    let email = null;

    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.slice(7), JWT_SECRET);
        userId = decoded.userId || decoded.id || null;
        email = decoded.email || null;
      } catch (_) {
        // 继续尝试 session token
      }
    }

    if (!userId && !email) {
      const session = parseSessionToken(req.headers['x-session-token'] || req.body?.sessionToken);
      if (session) {
        userId = session.user_id || session.userId || null;
        email = session.email || null;
      }
    }

    if (!userId && !email) {
      return res.status(401).json({
        success: false,
        error: 'UNAUTHORIZED',
        message: '请先登录后再使用学习试用'
      });
    }

    const numericId = Number(userId);
    const [rows] = await db.query(
      'SELECT id, email FROM kbit_users WHERE id = ? OR email = ? LIMIT 1',
      [Number.isFinite(numericId) ? numericId : 0, email || '']
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'USER_NOT_FOUND',
        message: '登录状态无效，请重新登录'
      });
    }

    req.trialUser = { id: rows[0].id, email: rows[0].email };
    next();
  } catch (error) {
    logger.error('[Agnes] 试用鉴权失败', { message: error.message });
    res.status(503).json({
      success: false,
      error: 'TRIAL_AUTH_UNAVAILABLE',
      message: '试用通道暂时不可用'
    });
  }
}

function fail(res, error) {
  const status = error.status || 502;
  const body = {
    success: false,
    error: error.code || 'AGNES_ERROR',
    message: error.message || '生成失败'
  };
  if (error.quota) body.quota = error.quota;
  res.status(status).json(body);
}

router.get('/status', requireTrialUser, async (req, res) => {
  try {
    const quota = await trialQuota.getQuota(req.trialUser.id);
    res.json({
      success: true,
      data: {
        enabled: TRIAL_ENABLED,
        channel: 'agnes',
        models: Array.from(agnesService.ALLOWED_IMAGE_MODELS),
        defaultModel: agnesService.DEFAULT_IMAGE_MODEL,
        videoModels: Array.from(agnesService.ALLOWED_VIDEO_MODELS),
        defaultVideoModel: agnesService.DEFAULT_VIDEO_MODEL,
        videoSeconds: Array.from(agnesService.ALLOWED_VIDEO_SECONDS),
        aspectRatios: Array.from(agnesService.ALLOWED_ASPECT_RATIOS),
        videoModes: Array.from(agnesService.ALLOWED_VIDEO_MODES),
        chatModels: Array.from(agnesService.ALLOWED_CHAT_MODELS),
        defaultChatModel: agnesService.DEFAULT_CHAT_MODEL,
        quota,
        queue: agnesImageQueue.stats,
        videoQueue: agnesVideoQueue.stats,
        keys: agnesService.getKeyStatus()
      }
    });
  } catch (error) {
    logger.error('[Agnes] 查询试用额度失败', { message: error.message });
    res.status(503).json({
      success: false,
      error: 'TRIAL_QUOTA_UNAVAILABLE',
      message: '试用额度暂时不可用'
    });
  }
});

router.post('/images/generations', requireTrialUser, async (req, res) => {
  if (!TRIAL_ENABLED) {
    return res.status(503).json({
      success: false,
      error: 'TRIAL_DISABLED',
      message: '学习试用通道暂未开放'
    });
  }

  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const count = Number(req.body?.n === undefined ? 1 : req.body.n);

  if (!prompt) {
    return fail(res, { status: 400, code: 'PROMPT_REQUIRED', message: '提示词不能为空' });
  }
  if (!Number.isInteger(count) || count < 1 || count > 4) {
    return fail(res, { status: 400, code: 'INVALID_IMAGE_COUNT', message: '图片数量必须是 1 到 4 的整数' });
  }

  let consumed = false;
  try {
    // 排队后再占用额度：队列满或排队超时不会白白消耗次数
    const { generated, quotaBefore } = await agnesImageQueue.run(async () => {
      const currentQuota = await trialQuota.consumeImages(req.trialUser.id, count);
      consumed = true;
      const image = await agnesService.generateImage({
        prompt,
        n: count,
        size: req.body?.size,
        model: req.body?.model,
        images: req.body?.images
      });
      return { generated: image, quotaBefore: currentQuota };
    }, { userId: req.trialUser.id });

    await recordUsage({
      userId: req.trialUser.id,
      userEmail: req.trialUser.email,
      requestId: generated.taskId || undefined,
      requestType: 'trial_image',
      model: generated.model,
      channelId: 'agnes',
      cost: 0,
      totalTokens: 0,
      status: 'success',
      ipAddress: req.ip
    });

    res.json({
      success: true,
      data: {
        taskId: generated.taskId,
        model: generated.model,
        images: generated.images,
        elapsedMs: generated.elapsedMs,
        quota: quotaBefore
      }
    });
  } catch (error) {
    if (consumed) {
      try {
        await trialQuota.releaseImages(req.trialUser.id, count);
      } catch (releaseError) {
        logger.error('[Agnes] 退回试用额度失败', {
          userId: req.trialUser.id,
          count,
          message: releaseError.message
        });
      }
    }
    logger.warn('[Agnes] 试用图片生成失败', {
      userId: req.trialUser.id,
      code: error.code,
      status: error.status,
      message: error.message
    });
    fail(res, error);
  }
});

// 创建视频试用任务（text / keyframe 模式，720P，4–5 秒）
router.post('/videos', requireTrialUser, async (req, res) => {
  if (!TRIAL_ENABLED) {
    return res.status(503).json({
      success: false,
      error: 'TRIAL_DISABLED',
      message: '学习试用通道暂未开放'
    });
  }

  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const seconds = Number(req.body?.seconds === undefined ? 5 : req.body.seconds);

  if (!prompt) {
    return fail(res, { status: 400, code: 'PROMPT_REQUIRED', message: '提示词不能为空' });
  }
  if (!agnesService.ALLOWED_VIDEO_SECONDS.has(seconds)) {
    return fail(res, { status: 400, code: 'INVALID_VIDEO_SECONDS', message: '视频时长仅支持 4 或 5 秒' });
  }

  let consumed = false;
  try {
    const { created, quotaBefore } = await agnesVideoQueue.run(async () => {
      const currentQuota = await trialQuota.consumeVideoSeconds(req.trialUser.id, seconds);
      consumed = true;
      const video = await agnesService.createVideo({
        prompt,
        seconds,
        mode: req.body?.mode,
        aspectRatio: req.body?.aspectRatio,
        firstFrame: req.body?.firstFrame,
        lastFrame: req.body?.lastFrame,
        model: req.body?.model
      });
      return { created: video, quotaBefore: currentQuota };
    }, { userId: req.trialUser.id });

    await recordUsage({
      userId: req.trialUser.id,
      userEmail: req.trialUser.email,
      requestId: created.taskId || created.videoId,
      requestType: 'trial_video',
      model: created.model,
      channelId: 'agnes',
      cost: 0,
      totalTokens: 0,
      status: 'success',
      ipAddress: req.ip
    });

    res.json({
      success: true,
      data: {
        videoId: created.videoId,
        taskId: created.taskId,
        status: created.status,
        progress: created.progress,
        model: created.model,
        seconds: created.seconds,
        size: created.size,
        mode: created.mode,
        aspectRatio: created.aspectRatio,
        elapsedMs: created.elapsedMs,
        quota: quotaBefore
      }
    });
  } catch (error) {
    if (consumed) {
      try {
        await trialQuota.releaseVideoSeconds(req.trialUser.id, seconds);
      } catch (releaseError) {
        logger.error('[Agnes] 退回视频试用额度失败', {
          userId: req.trialUser.id,
          seconds,
          message: releaseError.message
        });
      }
    }
    logger.warn('[Agnes] 试用视频创建失败', {
      userId: req.trialUser.id,
      code: error.code,
      status: error.status,
      message: error.message
    });
    fail(res, error);
  }
});

// 视频同域代理：上游视频域不带 CORS 头，前端加水印与播放都需要同域地址
const AGNES_MEDIA_HOST = /(^|\.)agnes-ai\.(space|com)$/i;

router.get('/videos/proxy', async (req, res) => {
  const target = typeof req.query.url === 'string' ? req.query.url : '';
  let parsed = null;
  try { parsed = new URL(target); } catch (_) { parsed = null; }

  if (!parsed || parsed.protocol !== 'https:' || !AGNES_MEDIA_HOST.test(parsed.hostname)) {
    return res.status(400).json({ success: false, error: 'INVALID_VIDEO_URL', message: '视频地址无效' });
  }

  try {
    const upstream = await axios.get(target, {
      responseType: 'stream',
      timeout: 120000,
      maxContentLength: Infinity,
      maxBodyLength: Infinity
    });
    res.status(200);
    res.setHeader('Content-Type', upstream.headers['content-type'] || 'video/mp4');
    if (upstream.headers['content-length']) {
      res.setHeader('Content-Length', upstream.headers['content-length']);
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    upstream.data.pipe(res);
    upstream.data.on('error', () => res.destroy());
  } catch (error) {
    logger.warn('[Agnes] 视频代理失败', { message: error.message });
    if (!res.headersSent) {
      res.status(502).json({ success: false, error: 'VIDEO_PROXY_FAILED', message: '视频读取失败' });
    } else {
      res.destroy();
    }
  }
});

// 查询视频试用任务状态
router.get('/videos/:videoId', requireTrialUser, async (req, res) => {
  try {
    const requestedModel = req.query?.model;
    const model = agnesService.ALLOWED_VIDEO_MODELS.has(requestedModel)
      ? requestedModel
      : agnesService.DEFAULT_VIDEO_MODEL;
    const result = await agnesService.getVideoStatus(req.params.videoId, model);
    res.json({ success: true, data: result });
  } catch (error) {
    logger.warn('[Agnes] 查询视频任务失败', {
      userId: req.trialUser.id,
      videoId: req.params.videoId,
      code: error.code,
      message: error.message
    });
    fail(res, error);
  }
});

// 对话试用（SSE；上游不支持流式时由服务层自动降级为非流式）
router.post('/chat/completions', requireTrialUser, async (req, res) => {
  if (!TRIAL_ENABLED) {
    return res.status(503).json({
      success: false,
      error: 'TRIAL_DISABLED',
      message: '学习试用通道暂未开放'
    });
  }

  let started = false;
  const startSse = () => {
    if (started) return;
    started = true;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
  };

  const writeChunk = (payload) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  const writeDone = () => {
    if (res.writableEnded || res.destroyed) return;
    res.write('data: [DONE]\n\n');
  };

  // 浏览器断开时停止上游请求，避免继续消耗额度
  const controller = new AbortController();
  const onClientClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', onClientClose);

  try {
    const result = await agnesService.streamChat({
      model: req.body?.model,
      messages: req.body?.messages,
      signal: controller.signal,
      onDelta: (delta) => {
        startSse();
        writeChunk({ delta });
      }
    });

    // 兜底：上游一次性返回（未走 onDelta）时补发整段
    if (!started) {
      startSse();
      writeChunk({ delta: result.text });
    }
    writeDone();
    if (!res.writableEnded) res.end();
  } catch (error) {
    logger.warn('[Agnes] 试用对话失败', {
      userId: req.trialUser.id,
      code: error.code,
      status: error.status,
      message: error.message
    });

    if (!started && !res.headersSent) {
      return fail(res, error);
    }

    writeChunk({ error: error.code || 'AGNES_ERROR', message: error.message || '对话失败' });
    writeDone();
    if (!res.writableEnded) res.end();
  } finally {
    res.off('close', onClientClose);
  }
});

module.exports = router;
