const axios = require('axios');
const fs = require('fs');
const path = require('path');
const JimpPkg = require('jimp');
// 兼容 jimp v0（Jimp.MIME_PNG / getBufferAsync）与 v1（JimpMime / getBuffer）
const Jimp = JimpPkg.Jimp || JimpPkg;
const JIMP_PNG = (JimpPkg.JimpMime && JimpPkg.JimpMime.png) || Jimp.MIME_PNG || 'image/png';
const { logger } = require('./loggerService');
const keyPool = require('./agnesKeyPool');
const { isWatermarkEnabled } = require('../config/watermark');

const BASE_URL = (process.env.AGNES_BASE_URL || 'https://apihub.agnes-ai.com/v1').replace(/\/+$/, '');
// 出图结果图片在 platform-outputs.agnes-ai.space，服务器同样可能出不了海；
// 配置 AGNES_ASSET_BASE 后统一走中转前缀（留空则保持原始地址）
const ASSET_BASE = (process.env.AGNES_ASSET_BASE || '').replace(/\/+$/, '');
const ASSET_HOSTS = ['https://platform-outputs.agnes-ai.space'];
const DEFAULT_IMAGE_MODEL = process.env.AGNES_IMAGE_MODEL || 'agnes-image-2.1-flash';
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
const ALLOWED_VIDEO_MODES = new Set(['text', 'keyframe']);

// 试用通道对话模型（免费额度，不扣积分）
const DEFAULT_CHAT_MODEL = process.env.AGNES_CHAT_MODEL || 'agnes-3.0-flash';
const ALLOWED_CHAT_MODELS = new Set(
  String(process.env.AGNES_CHAT_MODELS || 'agnes-3.0-flash,agnes-3.0-pro,agnes-2.5-flash')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);
const CHAT_TIMEOUT_MS = Number(process.env.AGNES_CHAT_TIMEOUT_MS || 90000);
const MAX_CHAT_MESSAGES = 40;
const MAX_CHAT_CHARS = 8000;

function createError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.isAgnesError = true;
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

/** 图生图输入：只接受 Data URI 或 http(s) 图片地址，最多 4 张 */
const MAX_REF_IMAGES = 4;
const MAX_REF_TOTAL_CHARS = 30 * 1000 * 1000;

function normalizeRefImages(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw createError(400, 'INVALID_IMAGE_INPUT', '参考图格式无效');
  }
  if (value.length > MAX_REF_IMAGES) {
    throw createError(400, 'TOO_MANY_IMAGES', `参考图最多 ${MAX_REF_IMAGES} 张`);
  }
  let total = 0;
  const normalized = [];
  for (const raw of value) {
    // 部分旧入口会把图片地址 HTML 转义（斜杠变成 &#x2F;），这里还原
    const item = typeof raw === 'string'
      ? raw
          .replace(/&#x2F;/gi, '/')
          .replace(/&#47;/g, '/')
          .replace(/&quot;/g, '"')
          .replace(/&#x3D;/g, '=')
          .replace(/&amp;/g, '&')
      : raw;
    if (typeof item !== 'string' || !(item.startsWith('data:image/') || /^https?:\/\//i.test(item))) {
      logger.warn('[Agnes] 参考图格式无效', {
        type: typeof item,
        prefix: typeof item === 'string' ? item.slice(0, 40) : String(item)
      });
      throw createError(400, 'INVALID_IMAGE_INPUT', '参考图必须是图片地址或 Base64');
    }
    total += item.length;
    if (total > MAX_REF_TOTAL_CHARS) {
      throw createError(413, 'IMAGE_INPUT_TOO_LARGE', '参考图体积过大');
    }
    normalized.push(item);
  }
  return normalized;
}


/**
 * 把上游异常映射为带 status/code 的业务错误。
 */
function mapUpstreamError(error) {
  // 只透传本服务构造的业务错误；axios 1.x 自带 status/code，必须二次映射
  if (error.isAgnesError) return error;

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

/**
 * 上游图片地址（platform-outputs.agnes-ai.space）不带 CORS 头：
 * 浏览器 fetch 会被拦、canvas 加水印会被污染。
 * 因此服务端先下载并内联为 base64，前端拿到 data URL 直接可用。
 */
/** 图片地址按配置换到中转前缀；未配置则原样返回 */
function rewriteAssetUrl(url) {
  const raw = String(url || '');
  if (!ASSET_BASE || !raw) return raw;
  for (const host of ASSET_HOSTS) {
    if (raw.startsWith(host)) return ASSET_BASE + raw.slice(host.length);
  }
  return raw;
}

async function inlineImageBase64(item) {
  if (!item.url || item.b64_json) return item;
  try {
    const res = await axios.get(rewriteAssetUrl(item.url), {
      responseType: 'arraybuffer',
      timeout: 30000,
      maxContentLength: 25 * 1024 * 1024
    });
    return {
      ...item,
      b64_json: Buffer.from(res.data).toString('base64'),
      mime_type: res.headers['content-type'] || 'image/png'
    };
  } catch (error) {
    logger.warn('[Agnes] 图片内联失败，回退原始地址', { message: error.message });
    return item;
  }
}

function normalizeImages(data) {
  if (!Array.isArray(data.data)) return [];
  return data.data.map((item) => ({
    url: item.url || null,
    b64_json: item.url ? null : (item.b64_json || null),
    revised_prompt: item.revised_prompt || null
  }));
}

/** 水印 Logo：优先环境变量，其次生产常见路径 */
const LOGO_CANDIDATES = [
  process.env.WATERMARK_LOGO_PATH,
  '/www/wwwroot/kbitai.com.cn/public/LOGOkbitwater.png',
  '/www/wwwroot/kbitai.com.cn/aitools/architect/LOGOkbitwater.png',
  path.join(__dirname, '../../public/LOGOkbitwater.png')
].filter(Boolean);

let logoPromise = null;

function loadLogo() {
  if (!logoPromise) {
    logoPromise = (async () => {
      for (const file of LOGO_CANDIDATES) {
        try {
          if (!fs.existsSync(file)) continue;
          return await Jimp.read(file);
        } catch (_) {
          // 继续尝试下一个路径
        }
      }
      throw new Error('水印 Logo 未找到');
    })();
    logoPromise.catch(() => { logoPromise = null; });
  }
  return logoPromise;
}

/**
 * 按系数压低整张 Logo 的透明度（直接改 alpha，避开 jimp 版本的 API 差异）
 */
function fadeAlpha(image, factor) {
  const data = image.bitmap.data;
  const ratio = Math.min(Math.max(factor, 0), 1);
  for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * ratio);
  return image;
}

/** 水印浓度：默认 35% 不透明度，可用 WATERMARK_OPACITY 调整 */
function watermarkOpacity() {
  const value = Number(process.env.WATERMARK_OPACITY);
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : 0.35;
}

/** 水印宽度占比：默认图片宽度的 10%，可用 WATERMARK_WIDTH_RATIO 调整 */
function watermarkWidthRatio() {
  const value = Number(process.env.WATERMARK_WIDTH_RATIO);
  return Number.isFinite(value) && value > 0 && value <= 0.5 ? value : 0.1;
}

/**
 * 试用图片叠加右下角 Logo 水印（默认宽 10%、不透明度 35%，轻到不抢画面）。
 * 水印失败不阻断生成，仅记录日志。
 */
async function watermarkBase64(base64) {
  // 用户自备 API Key，默认不加印（WATERMARK_ENABLED=1 才会执行）
  if (!isWatermarkEnabled()) return base64;
  const logo = await loadLogo();
  const img = await Jimp.read(Buffer.from(base64, 'base64'));
  const logoW = Math.max(56, Math.round(img.bitmap.width * watermarkWidthRatio()));
  const mark = logo.clone();
  if (Jimp.AUTO !== undefined) mark.resize(logoW, Jimp.AUTO);
  else mark.resize({ w: logoW });
  fadeAlpha(mark, watermarkOpacity());
  const margin = Math.max(10, Math.round(img.bitmap.width * 0.03));
  img.composite(
    mark,
    Math.max(0, img.bitmap.width - mark.bitmap.width - margin),
    Math.max(0, img.bitmap.height - mark.bitmap.height - margin)
  );
  const buffer = typeof img.getBufferAsync === 'function'
    ? await img.getBufferAsync(JIMP_PNG)
    : await img.getBuffer(JIMP_PNG);
  return buffer.toString('base64');
}

async function inlineAndWatermark(item) {
  const inlined = await inlineImageBase64(item);
  if (!inlined.b64_json) return inlined;
  try {
    return { ...inlined, b64_json: await watermarkBase64(inlined.b64_json), mime_type: 'image/png' };
  } catch (error) {
    logger.warn('[Agnes] 水印添加失败，返回原图', { message: error.message });
    return inlined;
  }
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
  const refImages = normalizeRefImages(options.images);
  const payload = { model, prompt, n, size };
  // Agnes 图生图：输入图片必须放在 extra_body.image，支持 Data URI 或图片 URL
  if (refImages.length > 0) {
    payload.extra_body = { image: refImages };
  }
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
      const normalized = normalizeImages(data);
      if (normalized.length === 0) {
        throw createError(502, 'AGNES_EMPTY_RESULT', 'Agnes 未返回图片');
      }
      const images = await Promise.all(normalized.map(inlineAndWatermark));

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

function normalizeVideoMode(value) {
  const mode = value || 'text';
  if (!ALLOWED_VIDEO_MODES.has(mode)) {
    throw createError(400, 'INVALID_VIDEO_MODE', '视频模式仅支持 text 或 keyframe');
  }
  return mode;
}

/** 首尾帧只接受可访问的图片地址或 data:image */
function normalizeFrameUrl(value, label) {
  const url = typeof value === 'string' ? value.trim() : '';
  if (!url) return '';
  if (!/^(https?:\/\/|data:image\/)/i.test(url)) {
    throw createError(400, 'INVALID_VIDEO_FRAME', `${label}必须是图片地址`);
  }
  if (url.length > 8 * 1024 * 1024) {
    throw createError(400, 'INVALID_VIDEO_FRAME', `${label}图片过大`);
  }
  return url;
}

/**
 * 调用 Agnes 创建视频任务（固定 720P）。
 * - text 模式：按 aspect_ratio 出画；
 * - keyframe 模式：传 first_frame / last_frame（至少一个），上游不允许 aspect_ratio。
 * 上游队列满时返回 AGNES_VIDEO_QUEUE_FULL，不扣额度。
 */
async function createVideo(options = {}) {
  const model = options.model || DEFAULT_VIDEO_MODEL;
  if (!ALLOWED_VIDEO_MODELS.has(model)) {
    throw createError(400, 'MODEL_NOT_ALLOWED', '该模型不允许在试用通道使用');
  }

  const prompt = normalizePrompt(options.prompt);
  const seconds = normalizeVideoSeconds(options.seconds);
  const mode = normalizeVideoMode(options.mode);
  const aspectRatio = mode === 'text' ? normalizeAspectRatio(options.aspectRatio) : null;

  const payload = {
    model,
    prompt,
    seconds: String(seconds),
    mode,
    size: '720P'
  };

  if (mode === 'text') {
    payload.aspect_ratio = aspectRatio;
  } else {
    const firstFrame = normalizeFrameUrl(options.firstFrame, '首帧');
    const lastFrame = normalizeFrameUrl(options.lastFrame, '尾帧');
    if (!firstFrame && !lastFrame) {
      throw createError(400, 'VIDEO_FRAME_REQUIRED', '首尾帧模式至少需要一张首帧或尾帧图片');
    }
    if (firstFrame) payload.first_frame = firstFrame;
    if (lastFrame) payload.last_frame = lastFrame;
  }

  const startedAt = Date.now();
  const maxAttempts = Math.max(1, keyPool.size());
  let lastError = null;
  // 免费通道排队满时延后重试一次：上游排队释放以分钟计，不重试等于直接失败
  let queueWaited = false;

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
        mode,
        aspectRatio: aspectRatio || null,
        elapsedMs: Date.now() - startedAt,
        keyId: key.id
      };
    } catch (error) {
      const mapped = mapUpstreamError(error);

      // 排队满只是暂时状态，不当成失败：等一段时间再试一次（AGNES_VIDEO_QUEUE_RETRY_MS=0 可关闭）
      if (mapped.code === 'AGNES_VIDEO_QUEUE_FULL' && !queueWaited) {
        const delayMs = Number(process.env.AGNES_VIDEO_QUEUE_RETRY_MS || 60000);
        if (delayMs > 0) {
          queueWaited = true;
          lastError = mapped;
          logger.warn('[Agnes] 免费视频排队已满，延后重试', { delayMs, attempt: attempt + 1 });
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          attempt -= 1;
          continue;
        }
      }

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

function normalizeChatModel(value) {
  const model = value || DEFAULT_CHAT_MODEL;
  if (!ALLOWED_CHAT_MODELS.has(model)) {
    throw createError(400, 'MODEL_NOT_ALLOWED', '该模型不允许在试用通道使用');
  }
  return model;
}

function normalizeChatMessages(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw createError(400, 'MESSAGES_REQUIRED', '消息不能为空');
  }
  if (value.length > MAX_CHAT_MESSAGES) {
    throw createError(400, 'TOO_MANY_MESSAGES', `消息最多 ${MAX_CHAT_MESSAGES} 条`);
  }
  return value.map((item) => {
    const role = item && item.role;
    const content = typeof item?.content === 'string' ? item.content : '';
    if (!['system', 'user', 'assistant'].includes(role)) {
      throw createError(400, 'INVALID_MESSAGE_ROLE', '消息角色不支持');
    }
    if (!content.trim()) {
      throw createError(400, 'MESSAGE_CONTENT_REQUIRED', '消息内容不能为空');
    }
    if (content.length > MAX_CHAT_CHARS) {
      throw createError(400, 'MESSAGE_TOO_LONG', `单条消息不能超过 ${MAX_CHAT_CHARS} 字`);
    }
    return { role, content };
  });
}

function buildUpstreamError(status, bodyText) {
  const error = new Error(`Agnes 上游返回 ${status}`);
  let data = {};
  try {
    data = JSON.parse(bodyText);
  } catch (_) {
    /* 上游可能返回纯文本 */
  }
  error.response = { status, data };
  return error;
}

/** 非流式对话：流式不可用时的兜底 */
async function chatCompletionOnce(key, model, messages, signal) {
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key.value}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ model, messages, stream: false }),
    signal
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw buildUpstreamError(response.status, bodyText);
  }

  const json = await response.json();
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw createError(502, 'AGNES_EMPTY_RESULT', 'Agnes 未返回内容');
  return String(content);
}

/** 单 Key 流式对话；上游不支持流式时自动降级为非流式 */
async function chatStreamOnce(key, model, messages, onDelta, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  const abort = () => controller.abort();

  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', abort, { once: true });
  }

  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key.value}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: controller.signal
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      // 400/404/405/415/422/501 视为「不支持流式」，换非流式再试一次
      if ([400, 404, 405, 415, 422, 501].includes(response.status)) {
        const content = await chatCompletionOnce(key, model, messages, controller.signal);
        onDelta(content);
        return { text: content, streamed: false };
      }
      throw buildUpstreamError(response.status, bodyText);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !response.body) {
      const json = await response.json();
      const content = json?.choices?.[0]?.message?.content;
      if (!content) throw createError(502, 'AGNES_EMPTY_RESULT', 'Agnes 未返回内容');
      onDelta(String(content));
      return { text: String(content), streamed: false };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        const line = block.split('\n').find((item) => item.startsWith('data:'));
        if (!line) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;

        let chunk = null;
        try {
          chunk = JSON.parse(payload);
        } catch (_) {
          continue;
        }

        const delta =
          chunk?.choices?.[0]?.delta?.content ||
          chunk?.choices?.[0]?.message?.content ||
          chunk?.delta ||
          '';
        if (delta) {
          text += delta;
          onDelta(delta);
        }
      }
    }

    if (!text) throw createError(502, 'AGNES_EMPTY_RESULT', 'Agnes 未返回内容');
    return { text, streamed: true };
  } catch (error) {
    if (error.name === 'AbortError' || error.code === 'ABORT_ERR') {
      throw createError(504, 'AGNES_TIMEOUT', '对话超时，请稍后重试');
    }
    throw mapUpstreamError(error);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', abort);
  }
}

/**
 * 流式对话（Key 池轮询）。
 * 429 冷却当前 Key、401/403 摘除，其余错误直接抛出由路由层输出。
 */
async function streamChat(options = {}) {
  const model = normalizeChatModel(options.model);
  const messages = normalizeChatMessages(options.messages);
  const onDelta = typeof options.onDelta === 'function' ? options.onDelta : () => {};
  const signal = options.signal;

  const maxAttempts = Math.max(1, keyPool.size());
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const key = await keyPool.acquireKey();
    try {
      const result = await chatStreamOnce(key, model, messages, onDelta, signal);
      keyPool.reportSuccess(key);
      return { model, text: result.text, streamed: result.streamed };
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

module.exports = {
  generateImage,
  watermarkBase64,
  createVideo,
  getVideoStatus,
  streamChat,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  DEFAULT_CHAT_MODEL,
  ALLOWED_IMAGE_MODELS,
  ALLOWED_VIDEO_MODELS,
  ALLOWED_VIDEO_SECONDS,
  ALLOWED_ASPECT_RATIOS,
  ALLOWED_VIDEO_MODES,
  ALLOWED_CHAT_MODELS,
  BASE_URL,
  getKeyStatus: keyPool.getStatus
};
