const axios = require('axios');
const { logger } = require('./loggerService');
const keyPool = require('./agnesKeyPool');

const BASE_URL = (process.env.AGNES_BASE_URL || 'https://apihub.agnes-ai.com/v1').replace(/\/+$/, '');
const DEFAULT_IMAGE_MODEL = process.env.AGNES_IMAGE_MODEL || 'agnes-image-2.5-flash';
const DEFAULT_VIDEO_MODEL = process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash';
const TIMEOUT_MS = Number(process.env.AGNES_TIMEOUT_MS || 120000);
const API_ORIGIN = new URL(BASE_URL).origin;

// 试用通道只允许免费图片模型，避免误调付费模型
const ALLOWED_IMAGE_MODELS = new Set([
  'agnes-image-2.0-flash',
  'agnes-image-2.1-flash',
  'agnes-image-2.5-flash'
]);

// 试用通道只开放免费视频模型，且仅 720P、4–5 秒
const ALLOWED_VIDEO_MODELS = new Set([
  'agnes-video-2.5-flash'
]);
const ALLOWED_VIDEO_SECONDS = new Set([4, 5]);
const ALLOWED_ASPECT_RATIOS = new Set(['16:9', '9:16', '1:1', '4:3', '3:4']);

function createError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function normalizeCount(value) {
  const count = Number(value === undefined ? 1 : value);
  if (!Number.isInteger(count) || count < 1 || count > 4) {
    throw createError(400, 'INVALID_IMAGE_COUNT', '图片数量必须是 1 到 4 的整数');
  }
  return count;
}

function normalizeSize(value) {
  const size = value || '1024x1024';
  if (typeof size !== 'string' || !/^\d{3,4}x\d{3,4}$/.test(size)) {
    throw createError(400, 'INVALID_IMAGE_SIZE', '图片尺寸格式无效');
  }
  return size;
}

function normalizePrompt(value) {
  const prompt = typeof value === 'string' ? value.trim() : '';
  if (!prompt) throw createError(400, 'PROMPT_REQUIRED', '提示词不能为空');
  if (prompt.length > 2000) throw createError(400, 'PROMPT_TOO_LONG', '提示词不能超过 2000 字');
  return prompt;
}

/**
 * 把上游异常映射为带 status/code 的业务错误。
 */
function mapUpstreamError(error) {
  if (error.status && error.code) return error;

  const upstreamStatus = error.response?.status || null;
  const upstreamData = error.response?.data || {};
  const upstreamCode = upstreamData?.error?.code || upstreamData?.code || null;

  let status = 502;
  let code = 'AGNES_UPSTREAM_ERROR';
  let message = 'Agnes 上游调用失败';

  if (upstreamStatus === 429) {
    status = 429;
    code = 'AGNES_RATE_LIMITED';
    message = 'Agnes 请求过于频繁，请稍后重试';
  } else if (upstreamCode === 'video_queue_full' || /video_queue_full/i.test(upstreamData?.message || '')) {
    status = 503;
    code = 'AGNES_VIDEO_QUEUE_FULL';
    message = '免费视频排队已满，请稍后重试';
  } else if (upstreamStatus === 503) {
    status = 503;
    code = 'AGNES_BUSY';
    message = 'Agnes 服务繁忙，请稍后重试';
  } else if (upstreamStatus === 401 || upstreamStatus === 403) {
    status = 502;
    code = 'AGNES_AUTH_FAILED';
    message = 'Agnes 鉴权失败，请联系管理员';
  } else if (error.code === 'ECONNABORTED') {
    status = 504;
    code = 'AGNES_TIMEOUT';
    message = 'Agnes 响应超时，请稍后重试';
  }

  logger.warn('[Agnes] 上游调用失败', {
    upstreamStatus,
    upstreamCode,
    code,
    message: error.message
  });

  const mapped = createError(status, code, message);
  mapped.upstreamStatus = upstreamStatus;
  return mapped;
}

function normalizeImages(data) {
  if (!Array.isArray(data.data)) return [];
  return data.data.map((item) => ({
    url: item.url || null,
    b64_json: item.url ? null : (item.b64_json || null),
    revised_prompt: item.revised_prompt || null
  }));
}

/**
 * 调用 Agnes 图片生成接口。
 * 多 Key 时依次尝试：429 冷却该 Key、401/403 摘除该 Key，再换下一个 Key。
 * 有 url 时不再返回体积很大的 b64_json。
 */
async function generateImage(options = {}) {
  const model = options.model || DEFAULT_IMAGE_MODEL;
  if (!ALLOWED_IMAGE_MODELS.has(model)) {
    throw createError(400, 'MODEL_NOT_ALLOWED', '该模型不允许在试用通道使用');
  }

  const prompt = normalizePrompt(options.prompt);
  const n = normalizeCount(options.n);
  const size = normalizeSize(options.size);
  const payload = { model, prompt, n, size };
  const startedAt = Date.now();
  const maxAttempts = Math.max(1, keyPool.size());
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const key = await keyPool.acquireKey();
    try {
      const response = await axios.post(`${BASE_URL}/images/generations`, payload, {
        headers: {
          Authorization: `Bearer ${key.value}`,
          'Content-Type': 'application/json'
        },
        timeout: TIMEOUT_MS
      });

      keyPool.reportSuccess(key);

      const data = response.data || {};
      const images = normalizeImages(data);
      if (images.length === 0) {
        throw createError(502, 'AGNES_EMPTY_RESULT', 'Agnes 未返回图片');
      }

      return {
        model,
        taskId: data.task_id || null,
        images,
        elapsedMs: Date.now() - startedAt,
        keyId: key.id
      };
    } catch (error) {
      const mapped = mapUpstreamError(error);

      if (mapped.code === 'AGNES_RATE_LIMITED') {
        keyPool.reportRateLimit(key);
        lastError = mapped;
        continue;
      }

      if (mapped.code === 'AGNES_AUTH_FAILED') {
        keyPool.reportAuthFailure(key);
        lastError = mapped;
        continue;
      }

      throw mapped;
    } finally {
      keyPool.releaseKey(key);
    }
  }

  throw lastError || createError(503, 'AGNES_BUSY', 'Agnes 服务繁忙，请稍后重试');
}

function normalizeVideoSeconds(value) {
  const seconds = Number(value === undefined ? 5 : value);
  if (!Number.isInteger(seconds) || !ALLOWED_VIDEO_SECONDS.has(seconds)) {
    throw createError(400, 'INVALID_VIDEO_SECONDS', '视频时长仅支持 4 或 5 秒');
  }
  return seconds;
}

function normalizeAspectRatio(value) {
  const ratio = value || '16:9';
  if (!ALLOWED_ASPECT_RATIOS.has(ratio)) {
    throw createError(400, 'INVALID_VIDEO_RATIO', '视频画幅不支持');
  }
  return ratio;
}

/**
 * 调用 Agnes 创建视频任务（text 模式，固定 720P）。
 * 上游队列满时返回 AGNES_VIDEO_QUEUE_FULL，不扣额度。
 */
async function createVideo(options = {}) {
  const model = options.model || DEFAULT_VIDEO_MODEL;
  if (!ALLOWED_VIDEO_MODELS.has(model)) {
    throw createError(400, 'MODEL_NOT_ALLOWED', '该模型不允许在试用通道使用');
  }

  const prompt = normalizePrompt(options.prompt);
  const seconds = normalizeVideoSeconds(options.seconds);
  const aspectRatio = normalizeAspectRatio(options.aspectRatio);
  const payload = {
    model,
    prompt,
    seconds: String(seconds),
    mode: 'text',
    size: '720P',
    aspect_ratio: aspectRatio
  };

  const startedAt = Date.now();
  const maxAttempts = Math.max(1, keyPool.size());
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const key = await keyPool.acquireKey();
    try {
      const response = await axios.post(`${BASE_URL}/videos`, payload, {
        headers: {
          Authorization: `Bearer ${key.value}`,
          'Content-Type': 'application/json'
        },
        timeout: TIMEOUT_MS
      });

      keyPool.reportSuccess(key);

      const data = response.data || {};
      const videoId = data.video_id || data.id || data.task_id || null;
      if (!videoId) {
        throw createError(502, 'AGNES_EMPTY_RESULT', 'Agnes 未返回视频任务');
      }

      return {
        model,
        videoId,
        taskId: data.id || data.task_id || null,
        status: data.status || 'queued',
        progress: Number(data.progress || 0),
        seconds,
        size: '720P',
        aspectRatio,
        elapsedMs: Date.now() - startedAt,
        keyId: key.id
      };
    } catch (error) {
      const mapped = mapUpstreamError(error);

      if (mapped.code === 'AGNES_RATE_LIMITED') {
        keyPool.reportRateLimit(key);
        lastError = mapped;
        continue;
      }

      if (mapped.code === 'AGNES_AUTH_FAILED') {
        keyPool.reportAuthFailure(key);
        lastError = mapped;
        continue;
      }

      throw mapped;
    } finally {
      keyPool.releaseKey(key);
    }
  }

  throw lastError || createError(503, 'AGNES_BUSY', 'Agnes 服务繁忙，请稍后重试');
}

/**
 * 查询视频任务状态。text 模式可只传 video_id，这里始终带 model_name。
 */
async function getVideoStatus(videoId, model = DEFAULT_VIDEO_MODEL) {
  if (!videoId || typeof videoId !== 'string') {
    throw createError(400, 'VIDEO_ID_REQUIRED', '缺少视频任务 ID');
  }

  const key = await keyPool.acquireKey();
  try {
    const response = await axios.get(`${API_ORIGIN}/agnesapi`, {
      params: { video_id: videoId, model_name: model },
      headers: { Authorization: `Bearer ${key.value}` },
      timeout: TIMEOUT_MS
    });

    keyPool.reportSuccess(key);
    const data = response.data || {};
    return {
      videoId,
      status: data.status || 'queued',
      progress: Number(data.progress || 0),
      url: data.url || null,
      error: data.error || null,
      seconds: data.seconds || null,
      size: data.size || null
    };
  } catch (error) {
    throw mapUpstreamError(error);
  } finally {
    keyPool.releaseKey(key);
  }
}

module.exports = {
  generateImage,
  createVideo,
  getVideoStatus,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  ALLOWED_IMAGE_MODELS,
  ALLOWED_VIDEO_MODELS,
  ALLOWED_VIDEO_SECONDS,
  ALLOWED_ASPECT_RATIOS,
  BASE_URL,
  getKeyStatus: keyPool.getStatus
};
