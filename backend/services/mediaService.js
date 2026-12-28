/**
 * 媒体原子能力：文生图 / 草图生图 / 线稿上色 / 总平上色 / 总平转鸟瞰 / 照片改造 / 高清 / 反推提示词
 * 通道：仅使用用户自有 Key（OpenAI / Google 等），平台不代付
 */
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const axios = require('axios');
const db = require('../db');
const providerRegistry = require('./providerRegistry');
const adapters = require('../providers');
const { decrypt } = require('./keyVault');
const { saveBuffer, saveBase64, STUDIO_DIR } = require('./studioAssets');
const egress = require('./egressGateway');

const promptScope = (prompt) => ({
  promptChars: String(prompt || '').length,
  promptHash: crypto.createHash('sha256').update(String(prompt || '')).digest('hex').slice(0, 16)
});

const OPERATIONS = {
  'text-to-image': {
    label: '文生图',
    describe: false,
    instruction: '生成一张建筑方案效果图，构图完整，真实材质与自然光。'
  },
  'sketch-to-render': {
    label: '草图转效果图',
    describe: true,
    instruction: '根据草图的空间布局与体量，生成写实建筑效果图，保持房间关系和主要体量。'
  },
  'line-art-color': {
    label: '线稿上色',
    describe: true,
    instruction: '把线稿转成彩色建筑表现图：保留布局、标注与流线关系，补充材质、色彩、阴影。'
  },
  'masterplan-color': {
    label: '总平上色',
    describe: true,
    instruction: '按建筑总平面线稿上色：道路、绿地、铺装、水面、建筑屋顶分区明确，保持原有轮廓与比例。'
  },
  'masterplan-birdseye': {
    label: '总平转鸟瞰',
    describe: true,
    instruction: '把总平面图转为鸟瞰效果图：保持建筑位置、道路与红线范围，增加体量高度、光影与周边环境。'
  },
  'photo-renovation': {
    label: '照片改造',
    describe: true,
    instruction: '把现状照片改造为完成后的设计效果图：保留建筑轮廓与视点，替换立面材质、门窗与景观。'
  },
  upscale: {
    label: '高清增强',
    describe: true,
    instruction: '对这张建筑效果图做高清增强：保持构图与材质不变，提升细节、锐度与干净度。'
  }
};

function clampSize(size) {
  const match = String(size || '1024x1024').match(/^(\d{3,4})x(\d{3,4})$/);
  if (!match) return { width: 1024, height: 1024, raw: '1024x1024' };
  const width = Math.max(512, Math.min(1536, Number(match[1])));
  const height = Math.max(512, Math.min(1536, Number(match[2])));
  return { width, height, raw: `${width}x${height}` };
}

function fileToDataUri(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
}

function resolveLocalFile(url) {
  if (!url) return null;
  const name = path.basename(String(url).split('?')[0]);
  const file = path.join(STUDIO_DIR, name);
  return fs.existsSync(file) ? file : null;
}

async function imageToDataUri(url) {
  if (!url) return null;
  const local = resolveLocalFile(url);
  if (local) return fileToDataUri(local);
  if (String(url).startsWith('data:')) return url;
  try {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
    const mime = res.headers['content-type'] || 'image/jpeg';
    return `data:${mime};base64,${Buffer.from(res.data).toString('base64')}`;
  } catch {
    return null;
  }
}

async function describeImage(userId, url, projectId = null) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return '';
  const dataUri = await imageToDataUri(url);
  if (!dataUri) return '';
  const model = process.env.MEDIA_VISION_MODEL || 'nvidia/nemotron-3.5-super-vl:free';
  const mimeMatch = String(dataUri).match(/^data:([^;]+);base64,/);
  const scopeSummary = {
    kind: 'vision',
    imageMime: mimeMatch ? mimeMatch[1] : 'image/*',
    imageBytes: Math.round(sourceBufferBytes(dataUri)),
    promptChars: 0
  };
  const gate = await egress.assertEgress(userId, { projectId, purpose: 'vision', provider: 'openrouter', model, scopeSummary });
  const callId = await egress.startModelCall(userId, { projectId, purpose: 'vision', provider: 'openrouter', model, consentId: gate.consentId, inputSummary: scopeSummary });
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: '用中文描述这张建筑图：空间布局、体量、材质、光线。120 字以内，不要客套。' },
            { type: 'image_url', image_url: { url: dataUri } }
          ]
        }],
        max_tokens: 400,
        reasoning: { enabled: false }
      })
    });
    const data = await res.json();
    const text = String(data.choices?.[0]?.message?.content || '').trim();
    await egress.finishModelCall(callId, { status: 'succeeded', outputRef: { chars: text.length }, usage: data.usage || null });
    return text;
  } catch (err) {
    await egress.finishModelCall(callId, { status: 'failed', errorCode: err.code || 'VISION_FAILED', errorMessage: err.message });
    if (err.code === 'CONSENT_REQUIRED' || err.code === 'EGRESS_BLOCKED') throw err;
    return '';
  }
}

function sourceBufferBytes(dataUri) {
  const idx = String(dataUri).indexOf(',');
  if (idx < 0) return 0;
  return Math.floor((String(dataUri).length - idx - 1) * 0.75);
}

// [下线] Pollinations 免费出图通道已于 2026-12-28 移除（产品改为纯 BYOK，平台不代付任何模型）

async function userImageProvider(userId) {
  const [rows] = await db.query(
    'SELECT provider_key, key_cipher, key_iv, key_tag FROM kbit_user_api_keys WHERE user_id = ? ORDER BY updated_at DESC',
    [userId]
  );
  for (const row of rows) {
    const provider = await providerRegistry.getProvider(row.provider_key, userId);
    if (!provider) continue;
    const model = (provider.models || []).find((item) => (item.capabilities || []).includes('image'));
    if (!model) continue;
    const apiKey = decrypt({ cipher: row.key_cipher, iv: row.key_iv, tag: row.key_tag });
    return { provider, model: model.id, apiKey };
  }
  return null;
}

async function generateViaUserKey(userId, { prompt, n, size, reference, projectId = null, scopeSummary = {} }) {
  const target = await userImageProvider(userId);
  if (!target) throw Object.assign(new Error('没有可用的图像 Key'), { code: 'NO_IMAGE_KEY' });
  const gate = await egress.assertEgress(userId, { projectId, purpose: 'image', provider: target.provider.key, model: target.model, scopeSummary });
  const callId = await egress.startModelCall(userId, { projectId, purpose: 'image', provider: target.provider.key, model: target.model, consentId: gate.consentId, inputSummary: scopeSummary });
  try {
    const result = await adapters.image(target.provider, target.apiKey, {
      model: target.model,
      prompt,
      n,
      size,
      imageUrl: reference || undefined
    });
    const urls = [];
    for (const image of result.images || []) {
      if (image.b64) urls.push(saveBase64(image.b64, `media-${Date.now()}.png`));
      else if (image.url) urls.push(image.url);
    }
    if (urls.length === 0) throw Object.assign(new Error('模型未返回图片'), { code: 'EMPTY_IMAGE' });
    await egress.finishModelCall(callId, { status: 'succeeded', outputRef: { images: urls.length }, usage: result.usage || null });
    return { urls, model: target.model, provider: target.provider.key };
  } catch (err) {
    await egress.finishModelCall(callId, { status: 'failed', errorCode: err.code || 'IMAGE_FAILED', errorMessage: err.message });
    throw err;
  }
}


async function startMediaJob(userId, operation, payload) {
  const jobId = crypto.randomUUID();
  try {
    await db.query(
      "INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, created_at, started_at) VALUES (?, ?, 'media', 'media', ?, 'running', 15, ?, NOW(), NOW())",
      [jobId, userId, operation, JSON.stringify(payload || {}).slice(0, 4000)]
    );
  } catch {
    /* 日志失败不影响生成 */
  }
  return jobId;
}

async function finishMediaJob(jobId, ok, output, error) {
  try {
    if (ok) {
      await db.query("UPDATE kbit_jobs SET status = 'succeeded', progress = 100, output_json = ?, finished_at = NOW() WHERE job_id = ?", [JSON.stringify(output || {}).slice(0, 4000), jobId]);
    } else {
      await db.query("UPDATE kbit_jobs SET status = 'failed', progress = 100, error_message = ?, finished_at = NOW() WHERE job_id = ?", [String(error || '媒体生成失败').slice(0, 500), jobId]);
    }
  } catch {
    /* 忽略日志更新失败 */
  }
}


async function archiveToProject(projectId, urls, operation) {
  try {
    const [rows] = await db.query('SELECT root_path FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId]);
    const root = rows[0]?.root_path;
    if (!root || !fs.existsSync(root)) return;
    const dir = path.join(root, 'studio-output', 'images');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    urls.forEach((url, index) => {
      const source = path.join(STUDIO_DIR, path.basename(String(url).split('?')[0]));
      if (!fs.existsSync(source)) return;
      const dest = path.join(dir, `效果图-${operation}-${stamp}-${index + 1}${path.extname(source) || '.jpg'}`);
      fs.copyFileSync(source, dest);
    });
  } catch {
    /* 归档失败不影响生成 */
  }
}

async function generate(userId, { operation = 'text-to-image', prompt = '', referenceUrl = '', size = '1024x1024', n = 1, seed, describe = true, projectId = null } = {}) {
  const op = OPERATIONS[operation];
  if (!op) throw Object.assign(new Error('不支持的图像操作'), { code: 'INVALID_OPERATION' });
  const count = Math.max(1, Math.min(3, Number(n) || 1));
  const { width, height, raw } = clampSize(size);

  const jobLogId = await startMediaJob(userId, operation, { operation, prompt, referenceUrl, size, n, projectId });
  const dailyLimit = Number(process.env.MEDIA_DAILY_IMAGES || 60);
  try {
    const [usedRows] = await db.query('SELECT images FROM kbit_media_usage WHERE user_id = ? AND day = CURDATE()', [userId]);
    const used = Number(usedRows[0]?.images || 0);
    if (used + count > dailyLimit) {
      throw Object.assign(new Error(`今日出图额度已用完（${dailyLimit} 张），可在 MEDIA_DAILY_IMAGES 调整`), { code: 'MEDIA_QUOTA_EXCEEDED' });
    }
  } catch (err) {
    if (err.code === 'MEDIA_QUOTA_EXCEEDED') throw err;
  }

  let finalPrompt = [prompt, op.instruction].filter(Boolean).join('。');
  if (referenceUrl && (op.describe || describe)) {
    let description = '';
    try {
      description = await describeImage(userId, referenceUrl, projectId);
    } catch (err) {
      if (err.code === 'CONSENT_REQUIRED' || err.code === 'EGRESS_BLOCKED') {
        await finishMediaJob(jobLogId, false, null, err.message);
        throw err;
      }
      description = '';
    }
    if (description) finalPrompt = `${finalPrompt}。参考图内容：${description}`;
  }

  const scopeSummary = {
    operation,
    ...promptScope(finalPrompt),
    reference: Boolean(referenceUrl),
    n: count,
    size: raw
  };
  const errors = [];
  // [BYOK] 只走用户自备 Key，平台不再提供免费或代付通道
  const attempts = [() => generateViaUserKey(userId, { prompt: finalPrompt, n: count, size: raw, reference: referenceUrl, projectId, scopeSummary })];
  for (const attempt of attempts) {
    try {
      const result = await attempt();
      try {
        await db.query(
          'INSERT INTO kbit_media_usage (user_id, day, images) VALUES (?, CURDATE(), ?) ON DUPLICATE KEY UPDATE images = images + VALUES(images)',
          [userId, result.urls.length]
        );
        if (projectId) {
          for (const url of result.urls) {
            await db.query(
              'INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider, reference_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
              [userId, projectId, url, operation, finalPrompt.slice(0, 2000), result.provider, referenceUrl || null]
            );
          }
        }
      } catch {
        /* 统计/入库失败不影响出图 */
      }
      await finishMediaJob(jobLogId, true, { images: result.urls, provider: result.provider });
      if (projectId) await archiveToProject(projectId, result.urls, operation);
      return { operation, prompt: finalPrompt, size: raw, ...result };
    } catch (err) {
      if (err.code === 'CONSENT_REQUIRED' || err.code === 'EGRESS_BLOCKED') {
        await finishMediaJob(jobLogId, false, null, err.message);
        throw err;
      }
      errors.push(`${err.code || 'ERR'}: ${err.message}`);
    }
  }
  throw Object.assign(new Error(`图像生成失败：${errors.join('；')}`), { code: 'IMAGE_FAILED' });
}

async function listProjectMedia(userId, projectId) {
  const [rows] = await db.query('SELECT id, url, operation, prompt, provider, reference_url, created_at FROM kbit_project_media WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 60', [userId, projectId]);
  return rows.map((row) => ({ id: Number(row.id), url: row.url, operation: row.operation, prompt: row.prompt, provider: row.provider, referenceUrl: row.reference_url || null, createdAt: row.created_at }));
}

async function reversePrompt(userId, imageUrl, projectId = null) {
  const description = await describeImage(userId, imageUrl, projectId);
  if (!description) throw Object.assign(new Error('反推提示词失败（需要可用的视觉模型）'), { code: 'REVERSE_PROMPT_FAILED' });
  return { prompt: description };
}


async function listIgnoredMedia(userId, projectId) {
  const [rows] = await db.query('SELECT url FROM kbit_canvas_ignored WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 300', [userId, projectId]);
  return rows.map((row) => row.url);
}

async function ignoreMedia(userId, projectId, urls) {
  const list = (Array.isArray(urls) ? urls : []).map((url) => String(url || '').trim()).filter(Boolean).slice(0, 50);
  for (const url of list) {
    await db.query('INSERT IGNORE INTO kbit_canvas_ignored (user_id, project_id, url) VALUES (?, ?, ?)', [userId, projectId, url]);
  }
  return await listIgnoredMedia(userId, projectId);
}

async function clearIgnoredMedia(userId, projectId) {
  await db.query('DELETE FROM kbit_canvas_ignored WHERE user_id = ? AND project_id = ?', [userId, projectId]);
  return [];
}

module.exports = { generate, reversePrompt, listProjectMedia, listIgnoredMedia, ignoreMedia, clearIgnoredMedia, OPERATIONS };
