/**
 * 变体对比服务（E4 方案分支与对比）
 *
 * 职责：算同组两张图的「视觉差异度」= 像素差 + 近似结构相似度。
 * 边界：这是给人看方案方向的参考值，不是几何精度，不能用于工程校核；
 *      图片读不到时返回 ok:false，绝不抛错影响任务接口。
 */
const fs = require('fs');
const path = require('path');
const JimpPkg = require('jimp');
// jimp v0 导出在模块本身，v1 导出在 .Jimp；两种都能用
const Jimp = JimpPkg.Jimp || JimpPkg;
const { STUDIO_DIR } = require('./studioAssets');

// 统一缩到 64×64 再比：速度稳定，且不受上游出图尺寸影响
const SAMPLE = 64;
const NOTE = '视觉差异度（仅用于方案方向比较；非几何精度，不可用于工程校核）';

/**
 * 把公网地址或本地路径换成可读的本地文件。
 * 产物地址形如 https://api.kbitai.com.cn/api/upload/studio/xxx.png，本地就在 uploads/studio。
 */
function toLocalFile(source) {
  const raw = String(source || '').trim();
  if (!raw) return null;
  if (fs.existsSync(raw)) return raw;
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    const name = path.basename(new URL(raw).pathname);
    const local = path.join(STUDIO_DIR, name);
    return fs.existsSync(local) ? local : null;
  } catch {
    return null;
  }
}

/** 读图 → 统一尺寸 → 取 RGB 与灰度采样 */
async function readSample(file) {
  const image = await Jimp.read(file);
  const width = image.bitmap.width;
  const height = image.bitmap.height;
  if (width !== SAMPLE || height !== SAMPLE) {
    // v0 是 resize(w, h, mode)，v1 是 resize({ w, h })
    if (Jimp.RESIZE_BILINEAR !== undefined) image.resize(SAMPLE, SAMPLE, Jimp.RESIZE_BILINEAR);
    else image.resize({ w: SAMPLE, h: SAMPLE });
  }
  const data = image.bitmap.data;
  const rgb = new Float64Array(SAMPLE * SAMPLE * 3);
  const gray = new Float64Array(SAMPLE * SAMPLE);
  for (let i = 0, p = 0; i < SAMPLE * SAMPLE; i += 1, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    // 人眼亮度权重，只用来比结构
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return { rgb, gray, size: `${width}x${height}` };
}

/** 灰度图求梯度幅值（3×3 邻域），代表画面的结构/轮廓 */
function gradientMap(gray) {
  const out = new Float64Array(SAMPLE * SAMPLE);
  for (let y = 1; y < SAMPLE - 1; y += 1) {
    for (let x = 1; x < SAMPLE - 1; x += 1) {
      const i = y * SAMPLE + x;
      const gx = gray[i + 1] - gray[i - 1];
      const gy = gray[i + SAMPLE] - gray[i - SAMPLE];
      out[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  return out;
}

function meanDiff(a, b, length) {
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / length;
}

/** 梯度余弦相似度：只比轮廓走向，比整体亮度更抗曝光差异 */
function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na < 1e-6 || nb < 1e-6) return null;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * 比较两张图
 * @returns {Promise<{ok:boolean, pixelDiff?:number, structureScore?:number|null, sizeA?:string, sizeB?:string, reason?:string, note:string}>}
 *   pixelDiff 0-100，越大差异越大；structureScore 0-100，越大结构越接近（null=两张图都没轮廓，无法比）
 */
async function compareVisual(sourceA, sourceB) {
  const fileA = toLocalFile(sourceA);
  const fileB = toLocalFile(sourceB);
  if (!fileA || !fileB) {
    return { ok: false, reason: '图片不在本地产物目录，无法比对', note: NOTE };
  }
  try {
    const [a, b] = await Promise.all([readSample(fileA), readSample(fileB)]);
    const pixelDiff = round1((meanDiff(a.rgb, b.rgb, a.rgb.length) / 255) * 100);
    const sim = cosine(gradientMap(a.gray), gradientMap(b.gray));
    return {
      ok: true,
      pixelDiff,
      structureScore: sim == null ? null : round1(Math.max(0, sim) * 100),
      sizeA: a.size,
      sizeB: b.size,
      note: NOTE
    };
  } catch (err) {
    return { ok: false, reason: `图片读取失败：${err.message}`, note: NOTE };
  }
}

module.exports = { compareVisual, toLocalFile, NOTE };
