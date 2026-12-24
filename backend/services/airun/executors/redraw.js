/**
 * airun · 局部重绘执行器（redraw）
 *
 * 思路：框选区域裁出来 → 以裁剪块为参考图让模型重画这一块 → 缩放到原尺寸 → 羽化贴回原图副本。
 * 关键点：未框选的像素一个都不动；不依赖模型支持蒙版（当前厂商没有蒙版能力）。
 */
const Jimp = require('jimp');
const adapters = require('../../../providers');
const { fetchBinary } = require('../../../providers/http');
const { saveBuffer } = require('../../studioAssets');

const MAX_SOURCE_BYTES = 12 * 1024 * 1024; // 原图上限，太大先截图
const MIN_REGION = 0.02; // 最小框选比例，太小的框贴回去没有意义
const FEATHER_PX = 6; // 边缘羽化像素，避免硬边
const SIZE_CHOICES = ['1024x1024', '1536x1024', '1024x1536'];

function fail(message, code) {
  return Object.assign(new Error(message), { code });
}

/** 区域用 0~1 相对坐标，跟原图分辨率解耦 */
function normRegion(region) {
  const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : NaN);
  const x = num(region && region.x);
  const y = num(region && region.y);
  const w = num(region && region.w);
  const h = num(region && region.h);
  if ([x, y, w, h].some((value) => Number.isNaN(value))) return null;
  if (x < 0 || y < 0 || w <= 0 || h <= 0) return null;
  if (x + w > 1.001 || y + h > 1.001) return null;
  if (w < MIN_REGION || h < MIN_REGION) return null;
  return { x, y, w, h };
}

function boxOf(region, width, height) {
  const x0 = Math.max(0, Math.round(region.x * width));
  const y0 = Math.max(0, Math.round(region.y * height));
  const x1 = Math.min(width, Math.max(x0 + 8, Math.round((region.x + region.w) * width)));
  const y1 = Math.min(height, Math.max(y0 + 8, Math.round((region.y + region.h) * height)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 按区域宽高比挑最接近的出图尺寸，减少后续缩放变形 */
function pickSize(width, height) {
  const ratio = width / Math.max(1, height);
  let best = SIZE_CHOICES[0];
  let bestGap = Infinity;
  for (const choice of SIZE_CHOICES) {
    const [w, h] = choice.split('x').map(Number);
    const gap = Math.abs(w / h - ratio);
    if (gap < bestGap) {
      bestGap = gap;
      best = choice;
    }
  }
  return best;
}

/** 读原图：支持 http(s)、data URI，也支持后端本地静态地址 */
async function readSource(url) {
  const raw = String(url || '').trim();
  if (!raw) throw fail('缺少原图地址', 'IMAGE_REQUIRED');
  if (raw.startsWith('data:')) {
    const base64 = raw.slice(raw.indexOf(',') + 1);
    return Buffer.from(base64, 'base64');
  }
  if (!/^https?:\/\//i.test(raw)) throw fail('原图地址不合法', 'IMAGE_REQUIRED');
  const buffer = await fetchBinary(raw);
  if (buffer.length > MAX_SOURCE_BYTES) {
    throw fail('原图超过 12MB，请先截图再框选重绘', 'IMAGE_TOO_LARGE');
  }
  return buffer;
}

/** 边缘羽化：alpha 从 0 渐变到 255，贴回时与原图自然过渡 */
function feather(patch, pixels) {
  const { bitmap } = patch;
  const w = bitmap.width;
  const h = bitmap.height;
  const limit = Math.max(1, Math.min(pixels, Math.floor(Math.min(w, h) / 4)));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const distance = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (distance >= limit) continue;
      const index = (w * y + x) * 4;
      const ratio = distance / limit;
      bitmap.data[index + 3] = Math.round(255 * ratio * ratio);
    }
  }
  return patch;
}

async function redraw(job, input, provider, apiKey) {
  const region = normRegion(input.region);
  if (!region) throw fail('请先在图上框出要改的区域', 'INVALID_REGION');

  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw fail('请写清楚这一块要怎么改', 'PROMPT_REQUIRED');

  const sourceUrl = input.baseImageUrl || input.imageUrl;
  const buffer = await readSource(sourceUrl);

  let base;
  try {
    base = await Jimp.read(buffer);
  } catch {
    throw fail('这张图不是位图，无法局部重绘', 'NOT_BITMAP');
  }

  const box = boxOf(region, base.bitmap.width, base.bitmap.height);
  const crop = base.clone().crop(box.x, box.y, box.w, box.h);
  const refBuffer = await crop.getBufferAsync(Jimp.MIME_PNG);

  // 让模型看到"这一块原本长什么样"，再按描述重画，衔接才自然
  const fullPrompt = [
    `只重绘这张参考图里的一块局部画面：${prompt}。`,
    '要求：保持原有的材质、灯光、透视与周围环境衔接自然，',
    '不要整幅重画，不要加文字与水印。'
  ].join('');

  const result = await adapters.image(provider, apiKey, {
    model: job.model,
    prompt: fullPrompt,
    size: pickSize(box.w, box.h),
    n: 1,
    imageUrl: `data:image/png;base64,${refBuffer.toString('base64')}`
  });

  const first = (result.images || [])[0] || {};
  let patchBuffer = null;
  if (first.b64) {
    patchBuffer = Buffer.from(first.b64, 'base64');
  } else if (first.url) {
    patchBuffer = await fetchBinary(first.url);
  }
  if (!patchBuffer || patchBuffer.length === 0) {
    throw fail('上游没有返回重绘结果', 'EMPTY_OUTPUT');
  }

  const patch = feather((await Jimp.read(patchBuffer)).resize(box.w, box.h), FEATHER_PX);
  const merged = base.clone().composite(patch, box.x, box.y);
  const output = await merged.getBufferAsync(Jimp.MIME_PNG);

  return {
    images: [{ url: saveBuffer(output, `${job.job_id}-redraw.png`) }],
    redraw: {
      mode: 'crop-paste',
      region,
      box,
      featherPx: FEATHER_PX,
      source: String(sourceUrl).slice(0, 500),
      prompt: prompt.slice(0, 600)
    },
    usage: result.usage || null
  };
}

async function run(job, input, provider, apiKey) {
  const result = await redraw(job, input, provider, apiKey);
  const output = { images: result.images, redraw: result.redraw };
  return { output, usage: result.usage || null };
}

module.exports = { run, redraw, normRegion, boxOf, pickSize };
