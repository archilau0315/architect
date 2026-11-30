/**
 * AI 导演服务（先计划后付费，P1-B）
 *
 * 输入创作主题/大纲，调用网关的小模型生成分镜草案（标题、镜头说明、提示词、建议模型/比例/时长），
 * 按 config/video_capabilities.json 校验建议参数，并按 services/videoPricing.js 估算费用。
 *
 * 只返回草案：不写库、不创建视频任务、不扣视频费用。
 * 网关不可用或解析失败时降级为规则拆分，保证界面仍可继续操作。
 */

const https = require('https');
const { logger } = require('./loggerService');
const { estimateCost } = require('./videoPricing');
const keyPool = require('./agnesKeyPool');
const capabilities = require('../../config/video_capabilities.json');

const ENGINES = capabilities.engines || {};
const DEFAULT_ENGINE = capabilities.default_engine;
// 小模型优先级：可用者优先，全部失败则降级
const CHAT_MODELS = String(process.env.PH8_PLAN_MODELS || 'gemini-2.5-flash,deepseek-v3.2')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const GATEWAY_HOST = (() => {
  const raw = process.env.PH8_GATEWAY_URL || 'https://wellai.cc';
  try {
    return new URL(raw).hostname;
  } catch {
    return 'wellai.cc';
  }
})();

const CHAT_TIMEOUT_MS = Number(process.env.PH8_PLAN_TIMEOUT_MS) || 45000;
// Agnes 文本模型（优先使用，走 Key 池轮询）
const AGNES_BASE_URL = (process.env.AGNES_BASE_URL || 'https://apihub.agnes-ai.com/v1').replace(/\/+$/, '');
const AGNES_CHAT_MODELS = String(process.env.AGNES_PLAN_MODELS || 'agnes-3.0-flash')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const AGNES_TIMEOUT_MS = Number(process.env.AGNES_PLAN_TIMEOUT_MS) || 90000;
const AGNES_MAX_TOKENS = Number(process.env.AGNES_PLAN_MAX_TOKENS) || 2500;
const MAX_SCENES = 12;
const MIN_SCENES = 1;

const clampSceneCount = (value, fallback = 6) => {
  const n = parseInt(value, 10);
  const base = Number.isFinite(n) ? n : fallback;
  return Math.min(MAX_SCENES, Math.max(MIN_SCENES, base));
};

/** 组装能力清单文本，供模型选择合法参数 */
const buildCapabilityHint = () =>
  Object.entries(ENGINES)
    .map(([engineId, cap]) => {
      return `${engineId}: 比例[${cap.ratios.join('/')}] 时长[${cap.durations.join('/')}s] 分辨率[${cap.resolutions.join('/')}]`;
    })
    .join('\n');

/** 调用网关 chat/completions（OpenAI 兼容），返回文本内容 */
const chatComplete = (model, messages, apiKey) =>
  new Promise((resolve, reject) => {
    const payload = JSON.stringify({ model, messages, temperature: 0.7, stream: false });
    const req = https.request(
      {
        hostname: GATEWAY_HOST,
        port: 443,
        path: '/v1/chat/completions',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          Authorization: `Bearer ${apiKey}`
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`GATEWAY_${res.statusCode}`));
          }
          try {
            const json = JSON.parse(data);
            const content = json?.choices?.[0]?.message?.content;
            if (!content) return reject(new Error('EMPTY_CONTENT'));
            resolve(String(content));
          } catch (err) {
            reject(new Error('BAD_RESPONSE'));
          }
        });
      }
    );
    req.setTimeout(CHAT_TIMEOUT_MS, () => req.destroy(new Error('TIMEOUT')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });

/** 调用 Agnes chat/completions（OpenAI 兼容），走 Key 池；超时重试一次，429 冷却换 Key，401/403 摘除 */
async function chatCompleteAgnes(model, messages) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const key = await keyPool.acquireKey();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AGNES_TIMEOUT_MS);
    try {
      const res = await fetch(`${AGNES_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key.value}`
        },
        body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: AGNES_MAX_TOKENS, stream: false }),
        signal: controller.signal
      });
      if (res.status === 429) {
        keyPool.reportRateLimit(key);
        throw new Error('AGNES_429');
      }
      if (res.status === 401 || res.status === 403) {
        keyPool.reportAuthFailure(key);
        throw new Error(`AGNES_${res.status}`);
      }
      if (!res.ok) throw new Error(`AGNES_${res.status}`);
      const json = await res.json();
      const content = json?.choices?.[0]?.message?.content;
      if (!content) throw new Error('EMPTY_CONTENT');
      keyPool.reportSuccess(key);
      return String(content);
    } catch (err) {
      if (err.name !== 'AbortError') throw err;
      logger.warn('[VideoDirector] Agnes 调用超时，准备重试', { model, attempt });
    } finally {
      clearTimeout(timer);
      keyPool.releaseKey(key);
    }
  }
  throw new Error('AGNES_TIMEOUT');
}

/** 从模型输出中提取 JSON 数组（兼容 ```json 包裹与前后说明文字） */
function extractJsonArray(text) {
  if (!text || typeof text !== 'string') return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 选择合法引擎；未知则回退默认引擎 */
function pickEngine(rawEngine) {
  if (rawEngine && ENGINES[rawEngine]) {
    return { engineId: rawEngine, cap: ENGINES[rawEngine] };
  }
  const hit = Object.entries(ENGINES).find(
    ([, cap]) => cap.remote_model === rawEngine || cap.gateway_model === rawEngine || cap.label === rawEngine
  );
  if (hit) return { engineId: hit[0], cap: hit[1] };
  return { engineId: DEFAULT_ENGINE, cap: ENGINES[DEFAULT_ENGINE] };
}

const pickRatio = (raw, cap) => (cap.ratios.includes(raw) ? raw : cap.ratios[0]);

function pickDuration(raw, cap) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return cap.durations[0];
  if (cap.durations.includes(n)) return n;
  // 选最接近的合法时长
  return cap.durations.reduce((best, cur) => (Math.abs(cur - n) < Math.abs(best - n) ? cur : best), cap.durations[0]);
}

const pickResolution = (raw, cap) => (cap.resolutions.includes(raw) ? raw : cap.resolutions[0]);

/** 规范化单条分镜建议，补齐合法参数并估算费用 */
function normalizeScene(item, index) {
  const { engineId, cap } = pickEngine(item?.engine || item?.model);
  const ratio = pickRatio(item?.ratio, cap);
  const duration = pickDuration(item?.duration, cap);
  const resolution = pickResolution(item?.resolution, cap);
  const { estimatedCost } = estimateCost(cap.remote_model, 'video');

  return {
    orderIndex: index,
    title: String(item?.title || `镜头 ${index + 1}`).slice(0, 100),
    shotNote: String(item?.shotNote || item?.note || '').slice(0, 500),
    prompt: String(item?.prompt || item?.description || '').slice(0, 2000),
    model: engineId,
    params: { engine: engineId, ratio, duration, resolution },
    estimatedCost: Math.round(estimatedCost * 10000) / 10000
  };
}

/** 规则拆分（网关不可用时的兜底草案） */
function buildFallbackScenes(outline, style, sceneCount) {
  const clean = String(outline || '').trim();
  const styleHint = style ? `风格：${style}。` : '';
  const segments = clean
    .split(/[\n。！？!?；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const scenes = [];
  for (let i = 0; i < sceneCount; i += 1) {
    const piece = segments[i] || segments[segments.length - 1] || clean;
    scenes.push(
      normalizeScene(
        {
          title: `镜头 ${i + 1}`,
          shotNote: piece,
          prompt: `${styleHint}${piece}`.trim()
        },
        i
      )
    );
  }
  return scenes;
}

const buildMessages = (outline, style, sceneCount) => [
  {
    role: 'system',
    content:
      '你是专业的短视频分镜导演。根据用户的大纲，拆分出分镜草案。' +
      '只输出 JSON 数组，不要任何解释。每个元素包含字段：' +
      'title(镜头标题)、shotNote(画面与运镜说明)、prompt(用于视频生成的提示词，具体可执行)、' +
      'engine(建议引擎)、ratio(画面比例)、duration(时长秒,数字)、resolution(分辨率)。' +
      'engine/ratio/duration/resolution 必须从给定能力清单中选择。'
  },
  {
    role: 'user',
    content:
      `创作大纲：\n${outline}\n\n` +
      (style ? `风格要求：${style}\n\n` : '') +
      `镜头数量：${sceneCount}\n\n可用引擎能力清单：\n${buildCapabilityHint()}`
  }
];

/**
 * 生成分镜草案
 * @param {{outline: string, style?: string, sceneCount?: number}} input
 * @returns {Promise<{scenes: Array, totalEstimatedCost: number, modelUsed: string|null, degraded: boolean}>}
 */
async function planScenes({ outline, style, sceneCount } = {}) {
  const safeCount = clampSceneCount(sceneCount);
  const text = String(outline || '').trim();
  if (!text) return { error: 'OUTLINE_REQUIRED' };

  const apiKey = process.env.PH8_API_KEY;
  const messages = buildMessages(text, style, safeCount);

  // 依次尝试：Agnes 文本模型优先（Key 池可用时），再回退 wellai 网关
  const attempts = [];
  if (keyPool.size() > 0) AGNES_CHAT_MODELS.forEach((model) => attempts.push({ provider: 'agnes', model }));
  if (apiKey) CHAT_MODELS.forEach((model) => attempts.push({ provider: 'ph8', model }));

  let lastError = null;
  for (const { provider, model } of attempts) {
    try {
      const content = provider === 'agnes'
        ? await chatCompleteAgnes(model, messages)
        : await chatComplete(model, messages, apiKey);
      const raw = extractJsonArray(content);
      if (!raw || raw.length === 0) {
        logger.warn('[VideoDirector] 模型返回无法解析，尝试下一个模型', { model });
        continue;
      }
      const scenes = raw.slice(0, safeCount).map((item, index) => normalizeScene(item, index));
      // 数量不足时用兜底补齐
      if (scenes.length < safeCount) {
        const extra = buildFallbackScenes(text, style, safeCount).slice(scenes.length);
        extra.forEach((scene, i) => {
          scene.orderIndex = scenes.length + i;
          scenes.push(scene);
        });
      }
      scenes.forEach((scene, index) => { scene.orderIndex = index; });
      const totalEstimatedCost = Math.round(scenes.reduce((sum, s) => sum + s.estimatedCost, 0) * 10000) / 10000;
      logger.info('[VideoDirector] 规划成功', { provider, model, sceneCount: scenes.length, totalEstimatedCost });
      return { scenes, totalEstimatedCost, modelUsed: model, degraded: false };
    } catch (err) {
      lastError = `${provider}/${model}: ${err.message}`;
      logger.warn('[VideoDirector] 模型调用失败，尝试下一个模型', { provider, model, error: err.message });
    }
  }

  // 全部失败：规则拆分
  const scenes = buildFallbackScenes(text, style, safeCount);
  const totalEstimatedCost = Math.round(scenes.reduce((sum, s) => sum + s.estimatedCost, 0) * 10000) / 10000;
  logger.warn('[VideoDirector] 已降级为规则拆分', {
    sceneCount: scenes.length,
    reason: lastError || 'NO_CHAT_PROVIDER'
  });
  return { scenes, totalEstimatedCost, modelUsed: null, degraded: true };
}

module.exports = {
  planScenes,
  clampSceneCount,
  MAX_SCENES,
  MIN_SCENES
};
