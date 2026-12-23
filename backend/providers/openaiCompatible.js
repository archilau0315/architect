/**
 * OpenAI 兼容协议适配器
 * 覆盖：OpenAI、OpenRouter、DeepSeek、Moonshot、智谱、硅基流动、自定义 Base URL
 */
const { joinUrl, requestJson, requestForm, normalizeUsage, ProviderError } = require('./http');

/** 统一消息结构；图片以 data URL 或公网 URL 传入（vision 模型） */
function normalizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ProviderError('BAD_REQUEST', 'messages 不能为空');
  }
  return messages.map((msg) => ({
    role: msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : 'user',
    content: msg.content
  }));
}

async function chat({ baseUrl, apiKey, model, messages, temperature = 0.7, maxTokens = 2048, jsonMode = false }) {
  if (!model) throw new ProviderError('BAD_REQUEST', '缺少模型 ID');

  const body = {
    model,
    messages: normalizeMessages(messages),
    temperature,
    stream: false
  };
  if (maxTokens) body.max_tokens = maxTokens;
  if (jsonMode) body.response_format = { type: 'json_object' };

  // OpenRouter：隐藏推理过程，避免把思维链当正文返回
  if (/openrouter\.ai/i.test(String(baseUrl))) {
    body.reasoning = { enabled: false };
  }

  const data = await requestJson(joinUrl(baseUrl, '/chat/completions'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body
  });

  const choice = data.choices?.[0];
  let text = choice?.message?.content;
  if (Array.isArray(text)) {
    text = text.map((part) => part?.text || '').join('');
  }
  // 推理型模型（如 Nemotron VL）有时只返回 reasoning，兜底使用
  if (typeof text !== 'string' || !text) text = choice?.message?.reasoning;
  if (typeof text !== 'string' || !text) {
    throw new ProviderError('EMPTY_OUTPUT', '上游没有返回文本内容');
  }

  return {
    text,
    finishReason: choice?.finish_reason || null,
    usage: normalizeUsage(data.usage),
    raw: data
  };
}

/** 读取参考图（data URL 或公网地址），供图生图 / 蒙版上传 */
async function loadReferenceImage(url, filename = 'reference.png') {
  const value = String(url || '');
  const match = value.match(/^data:([^;]+);base64,(.*)$/);
  if (match) {
    return { buffer: Buffer.from(match[2], 'base64'), contentType: match[1], filename };
  }
  if (/^https?:\/\//i.test(value)) {
    const response = await fetch(value);
    if (!response.ok) throw new ProviderError('NETWORK_ERROR', '参考图下载失败', response.status);
    const contentType = response.headers.get('content-type') || 'image/png';
    const ext = contentType.includes('jpeg') ? 'jpg' : contentType.includes('webp') ? 'webp' : 'png';
    return {
      buffer: Buffer.from(await response.arrayBuffer()),
      contentType,
      filename: `${filename.replace(/\.[^.]+$/, '')}.${ext}`
    };
  }
  return null;
}

/**
 * 生图 / 图生图 / 蒙版局部重绘
 * 传了 imageUrl 走 /images/edits（multipart），否则走 /images/generations
 * 传了 mask 时走原生蒙版通道：透明区域为重绘范围，蒙版外像素由上游保持（不做贴回）
 */
async function image({ baseUrl, apiKey, model, prompt, size = '1024x1024', n = 1, imageUrl, mask }) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');
  if (mask && !imageUrl) {
    throw new ProviderError('BAD_REQUEST', '蒙版局部重绘必须同时提供原图');
  }

  const reference = imageUrl ? await loadReferenceImage(imageUrl) : null;
  const maskFile = mask ? await loadReferenceImage(mask, 'mask.png') : null;
  if (mask && !maskFile) {
    throw new ProviderError('BAD_REQUEST', '蒙版图无法读取，请检查格式');
  }

  let data;
  if (reference) {
    const files = [{ name: 'image', ...reference }];
    if (maskFile) files.push({ name: 'mask', ...maskFile });
    try {
      data = await requestForm(joinUrl(baseUrl, '/images/edits'), {
        headers: { Authorization: `Bearer ${apiKey}` },
        fields: { model, prompt, n, size },
        files,
        timeout: 180000
      });
    } catch (err) {
      if (err.status === 404) {
        throw new ProviderError('UNSUPPORTED_PROTOCOL', '该网关未提供图生图（/images/edits）接口');
      }
      throw err;
    }
  } else {
    data = await requestJson(joinUrl(baseUrl, '/images/generations'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: { model, prompt, n, size }
    });
  }

  const images = (data.data || []).map((item) => ({
    url: item.url || null,
    b64: item.b64_json || null,
    revisedPrompt: item.revised_prompt || null
  }));
  if (images.length === 0) {
    throw new ProviderError('EMPTY_OUTPUT', '上游没有返回图片');
  }

  return { images, usage: normalizeUsage(data.usage), raw: data };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pickVideoUrl(data) {
  return (
    data?.url ||
    data?.video_url ||
    data?.output?.url ||
    data?.output?.video_url ||
    data?.data?.url ||
    data?.data?.video_url ||
    data?.result?.url ||
    ''
  );
}

/**
 * 视频生成（OpenAI 兼容网关）
 * 兼容两套常见路径：/videos（OpenAI Sora 风格）与 /video/generations（国内聚合网关）
 * 状态：queued / processing / completed / failed
 */
async function video({
  baseUrl,
  apiKey,
  model,
  prompt,
  imageUrl,
  durationSeconds = 4,
  onProgress
}) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');
  if (!model) throw new ProviderError('BAD_REQUEST', '缺少模型 ID');

  const headers = { Authorization: `Bearer ${apiKey}` };
  const body = { model, prompt, seconds: String(durationSeconds) };
  if (imageUrl) body.input_reference = imageUrl;

  let created;
  let fallback = false;
  try {
    created = await requestJson(joinUrl(baseUrl, '/videos'), {
      method: 'POST',
      headers,
      body,
      timeout: 60000
    });
  } catch (err) {
    if (err.status !== 404) throw err;
    created = await requestJson(joinUrl(baseUrl, '/video/generations'), {
      method: 'POST',
      headers,
      body: { ...body, duration: durationSeconds },
      timeout: 60000
    });
    fallback = true;
  }

  const taskId = created?.id || created?.task_id || created?.data?.id || created?.request_id;
  if (!taskId) throw new ProviderError('BAD_RESPONSE', '上游未返回任务编号');

  const statusPath = fallback ? `/video/generations/${taskId}` : `/videos/${taskId}`;
  onProgress?.(10);

  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(6000);
    const detail = await requestJson(joinUrl(baseUrl, statusPath), { headers, timeout: 60000 });

    const status = String(detail?.status || detail?.data?.status || '').toLowerCase();
    if (status === 'failed' || status === 'error') {
      const reason = detail?.error?.message || detail?.data?.error || '上游生成失败';
      throw new ProviderError('UPSTREAM_ERROR', String(reason).slice(0, 200));
    }

    const url = pickVideoUrl(detail);
    if (status === 'completed' || status === 'succeeded' || status === 'success' || (url && status !== 'processing')) {
      if (url) return { videos: [{ url, headers: {} }], usage: null, raw: detail };
      return {
        videos: [{ url: joinUrl(baseUrl, `/videos/${taskId}/content`), headers }],
        usage: null,
        raw: detail
      };
    }

    const rawProgress = detail?.progress ?? detail?.data?.progress;
    const percent = Number(rawProgress);
    if (Number.isFinite(percent)) {
      const value = percent <= 1 ? percent * 100 : percent;
      onProgress?.(Math.min(60 + value * 0.35, 95));
    }
  }
  throw new ProviderError('TIMEOUT', '视频生成超时（超过 10 分钟）');
}

/** 连通性自测：读取模型清单，不消耗生成额度 */
async function testKey({ baseUrl, apiKey }) {
  const data = await requestJson(joinUrl(baseUrl, '/models'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: 20000
  });
  const models = Array.isArray(data.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
  return { ok: true, modelCount: models.length, sample: models.slice(0, 10), models: models.slice(0, 200) };
}

module.exports = { chat, image, video, testKey };
