/**
 * 出图尺寸：一律以能力矩阵里该模型真实支持的尺寸为准，按底图/框的宽高比挑最接近的一档。
 * 好处：比例不变形（不再把 16:9 的底图塞进 1:1），也不会把模型不支持的尺寸发出去。
 */
const Jimp = require('jimp');
const { fetchBinary } = require('../../../providers/http');
const capabilityMatrix = require('../../../providers/capability');

const FALLBACK_SIZES = ['1024x1024', '1024x768', '768x1024'];
const MAX_PROBE_BYTES = 12 * 1024 * 1024;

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

module.exports = { supportedSizes, pickSizeByRatio, ratioOf, sizeForImage, FALLBACK_SIZES };
