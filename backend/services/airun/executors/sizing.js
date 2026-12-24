/**
 * 出图尺寸：一律以能力矩阵里该模型真实支持的尺寸为准，按底图/框的宽高比挑最接近的一档。
 * 好处：比例不变形（不再把 16:9 的底图塞进 1:1），也不会把模型不支持的尺寸发出去。
 */
const JimpPkg = require('jimp');
// 兼容 jimp v0（Jimp.MIME_PNG / 直接 require）与 v1（JimpMime / 需要取 .Jimp）
const Jimp = JimpPkg.Jimp || JimpPkg;
const JIMP_PNG = (JimpPkg.JimpMime && JimpPkg.JimpMime.png) || Jimp.MIME_PNG || 'image/png';
// jimp v1 的 crop/resize 只接受对象参数，传数字会被 zod 拦下（Expected object, received number）
const JIMP_V1 = Boolean(JimpPkg.JimpMime);
const cropCompat = (img, x, y, w, h) => (JIMP_V1 ? img.crop({ x, y, w, h }) : img.crop(x, y, w, h));
const resizeCompat = (img, w, h) => (JIMP_V1 ? img.resize({ w, h }) : img.resize(w, h));
const { fetchBinary } = require('../../../providers/http');
const capabilityMatrix = require('../../../providers/capability');

const FALLBACK_SIZES = ['1024x1024', '1024x768', '768x1024'];
const MAX_PROBE_BYTES = 12 * 1024 * 1024;
const DEFAULT_SIZE = '1024x1024';
const ALIGN = 16; // 宽高取 16 的倍数，缩放时不易出现半像素错位
const MAX_EDGE = 1536;
const MAX_AREA = 1536 * 1280;

/** 形如 1024x768 的像素尺寸 */
function isPixelSize(value) {
  return /^\d{3,4}x\d{3,4}$/i.test(String(value || '').trim());
}

/** 形如 16:9 的画幅 */
function isRatioToken(value) {
  return /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(String(value || '').trim());
}

/** 16:9 → 1.778 */
function ratioOfToken(value) {
  const [w, h] = String(value || '').split(':').map(Number);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

/** 1024x768 → 1.333 */
function ratioOfSize(value) {
  const [w, h] = String(value || '').toLowerCase().split('x').map(Number);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

/** 按比例算一组精确像素尺寸：长边 1536、16 的倍数、面积收边 */
function sizeFromRatio(ratio) {
  const target = Number(ratio);
  if (!Number.isFinite(target) || target <= 0) return DEFAULT_SIZE;
  if (Math.abs(target - 1) < 0.05) return DEFAULT_SIZE;

  let w = target >= 1 ? MAX_EDGE : MAX_EDGE * target;
  let h = target >= 1 ? MAX_EDGE / target : MAX_EDGE;
  const area = w * h;
  if (area > MAX_AREA) {
    const scale = Math.sqrt(MAX_AREA / area);
    w *= scale;
    h *= scale;
  }
  const align = (n) => Math.max(256, Math.round(n / ALIGN) * ALIGN);
  return `${align(w)}x${align(h)}`;
}

/** 从画幅清单里挑最接近的一档 */
function nearestRatioToken(ratio, list) {
  const target = Number(ratio);
  let best = list[0];
  let bestGap = Infinity;
  for (const item of list) {
    const value = ratioOfToken(item);
    if (value == null) continue;
    const gap = Math.abs(value - target);
    if (gap < bestGap) {
      bestGap = gap;
      best = item;
    }
  }
  return best;
}

/** 该模型支持的尺寸清单；矩阵没声明就用保守的默认三档 */
function supportedSizes(providerKey, model) {
  try {
    const capability = capabilityMatrix.getCapability(providerKey, model);
    const list = capability && capability.image ? capability.image.sizes : null;
    if (Array.isArray(list) && list.length > 0) return list;
  } catch {
    /* 读不到就用默认 */
  }
  return FALLBACK_SIZES;
}

/** 按宽高比挑最接近的一档 */
function pickSizeByRatio(ratio, sizes) {
  const target = Number(ratio);
  if (!Number.isFinite(target) || target <= 0) return sizes[0];
  let best = sizes[0];
  let bestGap = Infinity;
  for (const size of sizes) {
    const [w, h] = String(size).split('x').map(Number);
    if (!w || !h) continue;
    const gap = Math.abs(w / h - target);
    if (gap < bestGap) {
      bestGap = gap;
      best = size;
    }
  }
  return best;
}

/** 读图片真实宽高比：支持 http(s) 与 data URI，失败返回 null（不阻断出图） */
async function ratioOf(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  try {
    let buffer;
    if (raw.startsWith('data:')) {
      buffer = Buffer.from(raw.slice(raw.indexOf(',') + 1), 'base64');
    } else if (/^https?:\/\//i.test(raw)) {
      buffer = await fetchBinary(raw);
    } else {
      return null;
    }
    if (!buffer || buffer.length === 0 || buffer.length > MAX_PROBE_BYTES) return null;
    const image = await Jimp.read(buffer);
    const { width, height } = image.bitmap;
    if (!width || !height) return null;
    return width / height;
  } catch {
    return null;
  }
}

/** 一步到位：给底图地址，返回该模型支持且比例最接近的尺寸 */
async function sizeForImage(providerKey, model, imageUrl) {
  const sizes = supportedSizes(providerKey, model);
  const ratio = await ratioOf(imageUrl);
  return ratio ? pickSizeByRatio(ratio, sizes) : sizes[0];
}

function imageCapability(providerKey, model) {
  try {
    const capability = capabilityMatrix.getCapability(providerKey, model);
    return (capability && capability.image) || null;
  } catch {
    return null;
  }
}

/**
 * 一次性决定这次出图该传什么：像素尺寸 or 画幅档。
 * 优先级：显式像素尺寸 > 显式画幅 > 底图真实比例。
 * 模型声明了 aspectRatios 就传画幅；声明了尺寸白名单就挑最近一档；
 * 两者都没有且标了 freeSize（实测上游接受任意比例）就按比例算精确尺寸。
 *
 * options: { size, aspectRatio, ratio, imageUrl }
 */
async function resolveImageShape(providerKey, model, options = {}) {
  const capability = imageCapability(providerKey, model);
  const sizes = capability && Array.isArray(capability.sizes) && capability.sizes.length > 0 ? capability.sizes : null;
  const ratios = capability && Array.isArray(capability.aspectRatios) && capability.aspectRatios.length > 0
    ? capability.aspectRatios
    : null;
  const freeSize = Boolean(capability && capability.freeSize);

  const wanted = String(options.size || '').trim();

  // 1) 用户明确指定了像素尺寸：白名单内直接用，白名单外按比例近似
  if (isPixelSize(wanted)) {
    const size = !sizes || sizes.includes(wanted) ? wanted : pickSizeByRatio(ratioOfSize(wanted) || 1, sizes);
    return { size, aspectRatio: null, ratio: ratioOfSize(size) };
  }

  // 2) 目标比例：用户选的画幅 > 显式 aspectRatio > 调用方给的比例 > 底图实测比例
  let ratio = isRatioToken(wanted) ? ratioOfToken(wanted) : null;
  if (ratio == null && isRatioToken(options.aspectRatio)) ratio = ratioOfToken(options.aspectRatio);
  if (ratio == null && Number.isFinite(Number(options.ratio)) && Number(options.ratio) > 0) ratio = Number(options.ratio);
  if (ratio == null) ratio = await ratioOf(options.imageUrl);

  if (ratio == null) {
    return { size: sizes ? sizes[0] : DEFAULT_SIZE, aspectRatio: ratios ? ratios[0] : null, ratio: null };
  }

  // 3) 只认画幅的模型（Google / Imagen 系）
  if (ratios) return { size: null, aspectRatio: nearestRatioToken(ratio, ratios), ratio };

  // 4) 有尺寸白名单的模型（OpenAI 系）
  if (sizes) return { size: pickSizeByRatio(ratio, sizes), aspectRatio: null, ratio };

  // 5) 实测支持任意比例的模型（Agnes 试用通道）
  if (freeSize) return { size: sizeFromRatio(ratio), aspectRatio: null, ratio };

  // 6) 能力未知：保守三档
  return { size: pickSizeByRatio(ratio, FALLBACK_SIZES), aspectRatio: null, ratio };
}

/**
 * 交付侧比例归一：上游即便接受目标尺寸，也可能回 1538x863 这种近似值。
 * 偏差在 0.5%~5% 之间时居中裁到目标比例（几乎不损失画面）；
 * 超过 5% 说明模型没按要求出图，硬裁会毁构图，只记录不处理。
 */
const RATIO_TOLERANCE = 0.002;
const RATIO_MAX_CROP = 0.05;

async function fitBase64ToRatio(base64, ratio) {
  const target = Number(ratio);
  const passthrough = (extra) => ({ base64, applied: false, ...extra });
  if (!Number.isFinite(target) || target <= 0) return passthrough({ skipped: 'NO_TARGET' });

  let image;
  try {
    image = await Jimp.read(Buffer.from(String(base64 || ''), 'base64'));
  } catch {
    return passthrough({ skipped: 'NOT_BITMAP' });
  }

  const width = image.bitmap.width;
  const height = image.bitmap.height;
  if (!width || !height) return passthrough({ skipped: 'NOT_BITMAP' });

  const current = width / height;
  const gap = Math.abs(current - target) / target;
  const from = `${width}x${height}`;
  if (gap <= RATIO_TOLERANCE) return passthrough({ from });
  if (gap > RATIO_MAX_CROP) return passthrough({ from, skipped: 'TOO_FAR' });

  // cover 裁切：保留最大可用画面，只砍掉多出来的一条边
  let cropW = width;
  let cropH = height;
  if (current > target) cropW = Math.max(1, Math.round(height * target));
  else cropH = Math.max(1, Math.round(width / target));

  const x = Math.round((width - cropW) / 2);
  const y = Math.round((height - cropH) / 2);
  const cropped = cropCompat(image.clone(), x, y, cropW, cropH);
  const buffer = typeof cropped.getBufferAsync === 'function'
    ? await cropped.getBufferAsync(JIMP_PNG)
    : await cropped.getBuffer(JIMP_PNG);

  return {
    base64: buffer.toString('base64'),
    applied: true,
    from,
    to: `${cropW}x${cropH}`,
    ratio: cropW / cropH
  };
}

module.exports = {
  supportedSizes,
  pickSizeByRatio,
  ratioOf,
  sizeForImage,
  resolveImageShape,
  fitBase64ToRatio,
  sizeFromRatio,
  cropCompat,
  resizeCompat,
  nearestRatioToken,
  isPixelSize,
  isRatioToken,
  ratioOfToken,
  ratioOfSize,
  FALLBACK_SIZES,
  DEFAULT_SIZE
};
