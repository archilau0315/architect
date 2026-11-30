/**
 * 视频模型能力校验（P0 4.1）
 * 读取 config/video_capabilities.json，与前端共用同一份能力定义。
 * 前端限制不可信，服务端必须再校验一次。
 */
const config = require('../../config/video_capabilities.json');

const ENGINES = config.engines || {};

function resolveVideoCapability(modelOrEngineId) {
  if (!modelOrEngineId || typeof modelOrEngineId !== 'string') return null;
  if (ENGINES[modelOrEngineId]) {
    return { engineId: modelOrEngineId, capability: ENGINES[modelOrEngineId] };
  }
  const hit = Object.entries(ENGINES).find(([, cap]) => cap.remote_model === modelOrEngineId);
  return hit ? { engineId: hit[0], capability: hit[1] } : null;
}

function isVideoCreateRequest(method, fullPath, body) {
  return method === 'POST' && fullPath.includes('/videos') && !!body && !!body.model;
}

/**
 * 校验视频创建请求
 * @returns {null | {code: string, message: string}} null 表示通过
 */
function validateVideoCreateRequest(body) {
  const resolved = resolveVideoCapability(body.model);
  // 未登记的能力不拦截，避免影响新增模型；登记过的模型必须严格匹配配置
  if (!resolved) return null;

  const cap = resolved.capability;
  const ratio = body.ratio;
  if (ratio && !cap.ratios.includes(ratio)) {
    return {
      code: 'VIDEO_RATIO_UNSUPPORTED',
      message: `模型 ${body.model} 不支持比例 ${ratio}，可选：${cap.ratios.join(' / ')}`
    };
  }

  const duration = Number(body.duration);
  if (body.duration !== undefined && body.duration !== null && !cap.durations.includes(duration)) {
    return {
      code: 'VIDEO_DURATION_UNSUPPORTED',
      message: `模型 ${body.model} 不支持时长 ${body.duration}s，可选：${cap.durations.join(' / ')}s`
    };
  }

  if (body.resolution && !cap.resolutions.includes(body.resolution)) {
    return {
      code: 'VIDEO_RESOLUTION_UNSUPPORTED',
      message: `模型 ${body.model} 不支持分辨率 ${body.resolution}，可选：${cap.resolutions.join(' / ')}`
    };
  }

  return null;
}

module.exports = {
  resolveVideoCapability,
  isVideoCreateRequest,
  validateVideoCreateRequest,
  getEngineCapability: (engineId) => ENGINES[engineId] || null
};
