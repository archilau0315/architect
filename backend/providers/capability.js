/**
 * 能力矩阵读取器（改造方案 E2.1 后端侧）
 *
 * 与前端 `config/capability.matrix.ts` 共读同一个 JSON，禁止在别处再写一份模型能力。
 * 查不到模型时返回 null，调用方保持原行为（不阻断自定义厂商）。
 */
const matrix = require('../../config/capability.matrix.json');

const MODELS = Array.isArray(matrix.models) ? matrix.models : [];
const PROTOCOLS = matrix.protocols || {};

function getCapability(provider, model) {
  const providerKey = String(provider || '').trim();
  const modelId = String(model || '').trim();
  if (!providerKey || !modelId) return null;

  const raw = MODELS.find((item) => item.provider === providerKey && item.model === modelId);
  if (!raw) return null;

  const fallback = (PROTOCOLS[providerKey] && PROTOCOLS[providerKey].image) || (PROTOCOLS.unknown && PROTOCOLS.unknown.image) || {};
  const merged = { ...fallback, ...(raw.image || {}) };

  return {
    provider: raw.provider,
    model: raw.model,
    tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    image: raw.image
      ? {
          multiRef: Number(merged.multiRef) || 0,
          mask: Boolean(merged.mask),
          controlAxis: Boolean(merged.controlAxis),
          sizes: merged.sizes || null,
          aspectRatios: merged.aspectRatios || null,
          freeSize: Boolean(merged.freeSize),
          maxN: merged.maxN == null ? null : Number(merged.maxN),
          maxResolution: merged.maxResolution || null
        }
      : null,
    video: raw.video
      ? {
          modes: raw.video.modes || ['text'],
          seconds: raw.video.seconds || null,
          aspectRatios: raw.video.aspectRatios || null,
          maxResolution: raw.video.maxResolution || null
        }
      : null,
    notes: raw.notes || null
  };
}

/** 参考图直传张数；-1 = 矩阵无信息，调用方维持现状 */
function referenceLimit(provider, model) {
  const capability = getCapability(provider, model);
  return capability && capability.image ? capability.image.multiRef : -1;
}

/** 把图像请求参数收进模型真实支持范围，只返回需要覆盖的字段 */
function clampImageRequest(provider, model, request) {
  const input = request || {};
  const capability = getCapability(provider, model);
  const image = capability && capability.image;
  if (!image) return { patch: {}, adjustments: [] };

  const patch = {};
  const adjustments = [];

  const n = Number(input.n);
  if (image.maxN != null && Number.isFinite(n) && n > image.maxN) {
    patch.n = image.maxN;
    adjustments.push(`单次最多 ${image.maxN} 张，已调整`);
  }

  // 只对像素尺寸做收边；16:9 这类画幅由出图执行器换算，不能在这里被改成第一档
  const size = String(input.size || '').trim();
  const isPixelSize = /^\d{3,4}x\d{3,4}$/i.test(size) || size === 'auto';
  if (isPixelSize && image.sizes && image.sizes.length > 0 && !image.sizes.includes(size)) {
    patch.size = image.sizes[0];
    adjustments.push(`该模型不支持 ${size}，已改用 ${image.sizes[0]}`);
  }

  const ratio = String(input.aspectRatio || '').trim();
  if (ratio && image.aspectRatios && image.aspectRatios.length > 0 && !image.aspectRatios.includes(ratio)) {
    patch.aspectRatio = image.aspectRatios[0];
    adjustments.push(`该模型不支持画幅 ${ratio}，已改用 ${image.aspectRatios[0]}`);
  }

  return { patch, adjustments };
}

/**
 * 蒙版能力校验：不支持时必须明确拒绝，不允许静默"整图重生成再贴回"（反面模式 3）
 * 返回 { supported, unknown, reason }；unknown = 矩阵无信息，交给适配器最终裁决
 */
function checkMask(provider, model) {
  const capability = getCapability(provider, model);
  if (!capability || !capability.image) return { supported: true, unknown: true, reason: '' };
  if (capability.image.mask) return { supported: true, unknown: false, reason: '' };
  return {
    supported: false,
    unknown: false,
    reason: `${model} 不支持蒙版局部重绘，请改用支持蒙版的模型（如 gpt-image-1）`
  };
}

module.exports = { MATRIX_VERSION: matrix.version, getCapability, referenceLimit, clampImageRequest, checkMask };
