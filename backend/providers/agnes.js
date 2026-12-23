/**
 * Agnes 平台试用适配器（开发阶段免费模型）
 *
 * 与其它厂商不同：Key 由服务器环境变量提供（AGNES_API_KEY / AGNES_API_KEYS），
 * 用户无需自带；能力仅限图片与视频，能力与时长由 agnesService 校验。
 */
const agnesService = require('../services/agnesService');
const { ProviderError } = require('./http');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function image({ model, prompt, n = 1, size = '1024x1024', imageUrl, mask }) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');
  if (mask) {
    throw new ProviderError('MASK_UNSUPPORTED', 'Agnes 试用通道不支持蒙版局部重绘，请改用 OpenAI 兼容的 gpt-image-1');
  }

  const result = await agnesService.generateImage({
    model,
    prompt,
    n,
    size,
    images: imageUrl ? [imageUrl] : []
  });

  const images = (result.images || [])
    .map((item) => (item.b64_json ? { b64: item.b64_json } : { url: item.url || null }))
    .filter((item) => item.b64 || item.url);

  if (images.length === 0) {
    throw new ProviderError('EMPTY_OUTPUT', 'Agnes 没有返回图片');
  }

  return { images, usage: null };
}

async function video({ model, prompt, imageUrl, aspectRatio = '16:9', durationSeconds = 4, onProgress }) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');

  const mode = imageUrl ? 'first_frame' : 'text';
  const seconds = [4, 5].includes(Number(durationSeconds)) ? Number(durationSeconds) : 5;

  const created = await agnesService.createVideo({
    model,
    prompt,
    seconds,
    mode,
    aspectRatio,
    firstFrame: imageUrl || undefined
  });

  onProgress?.(15);
  const deadline = Date.now() + 10 * 60 * 1000;

  while (Date.now() < deadline) {
    await sleep(6000);
    const status = await agnesService.getVideoStatus(created.videoId, model);
    const value = String(status.status || '').toLowerCase();
    const progress = Number(status.progress);

    if (Number.isFinite(progress)) {
      onProgress?.(Math.min(95, 20 + progress * 0.75));
    }

    if (value === 'failed' || value === 'error') {
      throw new ProviderError('UPSTREAM_ERROR', String(status.error || 'Agnes 视频生成失败').slice(0, 200));
    }

    if (status.url && ['succeeded', 'completed', 'success', 'done'].includes(value)) {
      return { videos: [{ url: status.url }], usage: null, raw: status };
    }
    if (status.url && !value) {
      return { videos: [{ url: status.url }], usage: null, raw: status };
    }
  }

  throw new ProviderError('TIMEOUT', 'Agnes 视频生成超时（超过 10 分钟）');
}

async function chat() {
  throw new ProviderError('UNSUPPORTED_PROTOCOL', 'Agnes 试用通道当前只开放图片与视频');
}

async function testKey() {
  return { ok: true, modelCount: 3, sample: ['agnes-image-2.5-flash', 'agnes-video-2.5-flash'] };
}

module.exports = { chat, image, video, testKey };
