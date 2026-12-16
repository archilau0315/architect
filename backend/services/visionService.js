/**
 * 现状地形图解读：用用户自己的视觉模型读图，结果写回项目
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const providerRegistry = require('./providerRegistry');
const { decrypt } = require('./keyVault');
const adapters = require('../providers');
const { STUDIO_DIR } = require('./studioAssets');
const egress = require('./egressGateway');

async function runVisionChat(userId, projectId, target, scopeSummary, messages, maxTokens) {
  const gate = await egress.assertEgress(userId, {
    projectId,
    purpose: 'vision',
    provider: target.provider.key,
    model: target.model.id,
    scopeSummary
  });
  const callId = await egress.startModelCall(userId, {
    projectId,
    purpose: 'vision',
    provider: target.provider.key,
    model: target.model.id,
    consentId: gate.consentId,
    inputSummary: scopeSummary
  });
  try {
    const result = await adapters.chat(target.provider, target.apiKey, {
      model: target.model.id,
      messages,
      temperature: 0.2,
      maxTokens
    });
    await egress.finishModelCall(callId, {
      status: 'succeeded',
      outputRef: { chars: String(result?.text || '').length },
      usage: result?.usage || null
    });
    return result;
  } catch (err) {
    await egress.finishModelCall(callId, { status: 'failed', errorCode: err.code || 'VISION_FAILED', errorMessage: err.message });
    throw err;
  }
}

function fail(code, message) {
  return Object.assign(new Error(message), { code });
}

function visionScore(target) {
  const id = target.model.id;
  let score = 0;
  if (id === 'nvidia/nemotron-3.5-super-vl:free') score += 10;
  else if (id === 'openrouter/free') score += 9;
  else if (/:free$/.test(id)) score += 7;
  if (target.provider.key === 'openrouter') score += 3;
  if (/gemini/i.test(id)) score += 2;
  if (/flash/i.test(id)) score += 1;
  if (target.provider.protocol === 'google') score += 2;
  return score;
}

async function pickVision(userId) {
  const [keys] = await db.query('SELECT * FROM kbit_user_api_keys WHERE user_id = ?', [userId]);
  const candidates = [];

  for (const row of keys) {
    const provider = await providerRegistry.getProvider(row.provider_key, userId);
    if (!provider || !['google', 'openai'].includes(provider.protocol)) continue;
    const model = (provider.models || []).find((item) => item.capabilities?.includes('vision'));
    if (!model) continue;
    try {
      const apiKey = decrypt({ cipher: row.key_cipher, iv: row.key_iv, tag: row.key_tag });
      candidates.push({ provider, model, apiKey });
    } catch {
      /* 密钥解密失败就换下一个 */
    }
  }

  // 开发阶段优先：OpenRouter 的 Gemini Flash；没有用户 Key 时用 env 兜底
  candidates.sort((a, b) => visionScore(b) - visionScore(a));
  if (candidates.length > 0) return candidates[0];

  const envKey = process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_KEY;
  if (envKey) {
    const provider = await providerRegistry.getProvider('openrouter', userId);
    const models = provider?.models || [];
    const model = models.find((item) => item.id === 'nvidia/nemotron-3.5-super-vl:free')
      || models.find((item) => item.id === 'openrouter/free')
      || models.find((item) => /gemini/i.test(item.id) && item.capabilities?.includes('vision'))
      || models.find((item) => item.capabilities?.includes('vision'));
    if (provider && model) return { provider, model, apiKey: envKey };
  }

  return null;
}

async function analyzeSite(userId, projectId) {
  const [rows] = await db.query(
    'SELECT * FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1',
    [projectId, userId]
  );
  if (rows.length === 0) throw fail('PROJECT_NOT_FOUND', '项目不存在或无权访问');

  const project = rows[0];
  if (!project.master_plan_url) throw fail('NO_PLAN', '还没有上传现状地形图');
  if (String(project.master_plan_mime || '').includes('pdf') || String(project.master_plan_url).toLowerCase().includes('.pdf')) {
    throw fail('PDF_UNSUPPORTED', 'PDF 地形图暂不能直接解读，请上传图片版（jpg/png/webp）');
  }

  const filename = decodeURIComponent(String(project.master_plan_url).split('?')[0].split('/').pop());
  const filePath = path.join(STUDIO_DIR, filename);
  if (!fs.existsSync(filePath)) throw fail('FILE_MISSING', '地形图文件不存在，请重新上传');

  const mime = project.master_plan_mime || 'image/jpeg';
  const b64 = fs.readFileSync(filePath).toString('base64');

  const target = await pickVision(userId);
  if (!target) {
    throw fail('NO_VISION_MODEL', '没有可用的视觉模型，请在模型市场配置 Gemini / GPT-4o 等支持识图的 Key');
  }

  const prompt = [
  '这是建筑项目的现状测绘图纸（可能是平面图或总图）。只根据图上可见信息输出，看不清写「不可见」，不要编造。',
  '红色小字是 FL/CRL 高程标注，请只列出不重复的数值（每个数值只写一次）；若图中没有红色边界线，请明确写「无红色边界线」。',
    '1. 用地边界与退界',
    '2. 等高线走向与坡度（陡缓、制高点）',
    '3. 道路、出入口与停车',
    '4. 周边建筑、水体、植被、遮挡',
    '5. 对设计的 3 条硬约束',
    '用短句，分 5 段，不要客套。'
  ].join('\n');

  const messages = target.provider.protocol === 'google'
    ? [{ role: 'user', content: [{ text: prompt }, { inlineData: { mimeType: mime, data: b64 } }] }]
    : [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }
        ]
      }];

  const scopeSummary = {
    kind: 'site',
    imageMime: mime,
    imageBytes: Buffer.byteLength(b64, 'base64'),
    promptChars: prompt.length
  };
  const result = await runVisionChat(userId, projectId, target, scopeSummary, messages, 4000);

  let text = String(result?.text || '').trim();
  // 去掉模型输出的重复数值（例如连续重复 90.77）
  text = text.replace(/(\b\d{2,3}\.\d+\b)(?:[\s,，]+\1)+/g, '$1');
  if (!text) throw fail('EMPTY_ANALYSIS', '模型没有返回解读内容');

  await db.query(
    'UPDATE kbit_studio_projects SET site_analysis = ?, site_analysis_at = NOW() WHERE id = ? AND user_id = ?',
    [text, projectId, userId]
  );

  return { text, model: target.model.id, provider: target.provider.key };
}


async function analyzeSketch(userId, buffer, mime = 'image/png', projectId = null) {
  const target = await pickVision(userId);
  if (!target) throw fail('NO_VISION_MODEL', '没有可用的视觉模型，请在模型市场配置支持识图的 Key');

  const b64 = Buffer.from(buffer).toString('base64');
  const prompt = [
    '这是用户手绘的设计草图（可能是平面、剖面、体量或意向图）。只根据图上能看到的内容输出，看不清写「不可见」，不要编造。',
    '1. 图面类型与主要元素',
    '2. 空间与体量关系',
    '3. 流线或箭头方向',
    '4. 图中文字标注（逐条）',
    '5. 对方案的 3 条可执行建议',
    '用短句分 5 段，不要客套。'
  ].join('\n');

  const messages = target.provider.protocol === 'google'
    ? [{ role: 'user', content: [{ text: prompt }, { inlineData: { mimeType: mime, data: b64 } }] }]
    : [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }
        ]
      }];

  const scopeSummary = {
    kind: 'sketch',
    imageMime: mime,
    imageBytes: Buffer.byteLength(b64, 'base64'),
    promptChars: prompt.length
  };
  const result = await runVisionChat(userId, projectId, target, scopeSummary, messages, 2000);
  const text = String(result?.text || '').trim();
  if (!text) throw fail('EMPTY_ANALYSIS', '模型没有返回解读内容');
  return { text, model: target.model.id, provider: target.provider.key };
}

module.exports = { analyzeSite, analyzeSketch };
