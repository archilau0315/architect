/**
 * Google Gemini 原生协议适配器
 * - 对话：v1beta/models/{model}:generateContent
 * - 生图：v1beta/models/{model}:predict（Imagen）
 * 密钥通过 query 参数 key 传递（Google 官方约定）。
 */
const { joinUrl, requestJson, normalizeUsage, ProviderError } = require('./http');

const GEMINI_ROLE = { assistant: 'model', system: 'user', user: 'user' };

/** 解析 data URL 或公网图片地址，转为 Gemini 的 part */
function toImagePart(url) {
  const value = String(url || '');
  const match = value.match(/^data:([^;]+);base64,(.*)$/);
  if (match) {
    return { inlineData: { mimeType: match[1], data: match[2] } };
  }
  if (/^https?:\/\//i.test(value)) {
    return { fileData: { fileUri: value } };
  }
  return null;
}

function toParts(content) {
  if (typeof content === 'string') return [{ text: content }];
  if (!Array.isArray(content)) return [];
  const parts = [];
  content.forEach((item) => {
    if (!item) return;
    if (item.type === 'text' && item.text) {
      parts.push({ text: item.text });
    } else if (item.type === 'image_url') {
      const part = toImagePart(item.image_url?.url || item.image_url);
      if (part) parts.push(part);
    }
  });
  return parts;
}

function buildContents(messages) {
  const contents = [];
  const systemTexts = [];
  messages.forEach((msg) => {
    if (msg.role === 'system') {
      systemTexts.push(typeof msg.content === 'string' ? msg.content : toParts(msg.content).map((p) => p.text).join('\n'));
      return;
    }
    contents.push({ role: GEMINI_ROLE[msg.role] || 'user', parts: toParts(msg.content) });
  });
  return { contents, systemTexts };
}

async function chat({ baseUrl, apiKey, model, messages, temperature = 0.7, maxTokens = 2048 }) {
  if (!model) throw new ProviderError('BAD_REQUEST', '缺少模型 ID');
  const { contents, systemTexts } = buildContents(messages);
  if (contents.length === 0) throw new ProviderError('BAD_REQUEST', 'messages 不能为空');

  const body = {
    contents,
    generationConfig: { temperature, maxOutputTokens: maxTokens }
  };
  const system = systemTexts.filter(Boolean).join('\n');
  if (system) body.systemInstruction = { parts: [{ text: system }] };

  const url = `${joinUrl(baseUrl, `/models/${encodeURIComponent(model)}:generateContent`)}?key=${encodeURIComponent(apiKey)}`;
  const data = await requestJson(url, { method: 'POST', body, timeout: 180000 });

  const parts = data.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('').trim();
  if (!text) throw new ProviderError('EMPTY_OUTPUT', '上游没有返回文本内容');

  return {
    text,
    finishReason: data.candidates?.[0]?.finishReason || null,
    usage: normalizeUsage(data.usageMetadata),
    raw: data
  };
}

async function image({ baseUrl, apiKey, model, prompt, n = 1, aspectRatio = '1:1', imageUrl, mask }) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');
  if (mask) {
    throw new ProviderError('MASK_UNSUPPORTED', 'Gemini / Imagen 不支持蒙版局部重绘，请改用 OpenAI 兼容的 gpt-image-1');
  }
  if (imageUrl) {
    throw new ProviderError('UNSUPPORTED_PROTOCOL', 'Gemini / Imagen 暂不支持图生图，请改用 OpenAI 兼容厂商');
  }

  const url = `${joinUrl(baseUrl, `/models/${encodeURIComponent(model)}:predict`)}?key=${encodeURIComponent(apiKey)}`;
  const data = await requestJson(url, {
    method: 'POST',
    body: { instances: [{ prompt }], parameters: { sampleCount: n, aspectRatio } },
    timeout: 180000
  });

  const images = (data.predictions || []).map((item) => ({
    url: null,
    b64: item.bytesBase64Encoded || null,
    revisedPrompt: null
  })).filter((item) => item.b64);
  if (images.length === 0) throw new ProviderError('EMPTY_OUTPUT', '上游没有返回图片');

  return { images, usage: null, raw: data };
}

async function testKey({ baseUrl, apiKey }) {
  const data = await requestJson(`${joinUrl(baseUrl, '/models')}?key=${encodeURIComponent(apiKey)}`, {
    method: 'GET',
    timeout: 20000
  });
  const models = Array.isArray(data.models) ? data.models.map((m) => (m.name || '').replace(/^models\//, '')) : [];
  return { ok: true, modelCount: models.length, sample: models.slice(0, 10), models: models.slice(0, 200) };
}

/** 把参考图（data URL 或公网地址）转成 Veo 需要的 inline image */
async function toInlineImage(url) {
  const value = String(url || '');
  const match = value.match(/^data:([^;]+);base64,(.*)$/);
  if (match) return { mimeType: match[1], bytesBase64Encoded: match[2] };
  if (/^https?:\/\//i.test(value)) {
    const response = await fetch(value);
    if (!response.ok) throw new ProviderError('NETWORK_ERROR', '参考图下载失败', response.status);
    const mimeType = response.headers.get('content-type') || 'image/png';
    const buffer = Buffer.from(await response.arrayBuffer());
    return { mimeType, bytesBase64Encoded: buffer.toString('base64') };
  }
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 视频生成（Veo predictLongRunning + 轮询）
 * 返回上游临时地址与下载所需请求头，由任务执行器落盘到本地。
 */
async function video({
  baseUrl,
  apiKey,
  model,
  prompt,
  imageUrl,
  aspectRatio = '16:9',
  durationSeconds = 4,
  onProgress
}) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');
  if (!model) throw new ProviderError('BAD_REQUEST', '缺少模型 ID');

  const instance = { prompt };
  if (imageUrl) {
    const inline = await toInlineImage(imageUrl);
    if (inline) instance.image = inline;
  }

  const key = encodeURIComponent(apiKey);
  const started = await requestJson(
    `${joinUrl(baseUrl, `/models/${encodeURIComponent(model)}:predictLongRunning`)}?key=${key}`,
    {
      method: 'POST',
      body: { instances: [instance], parameters: { aspectRatio, durationSeconds } },
      timeout: 60000
    }
  );
  const operationName = started.name;
  if (!operationName) throw new ProviderError('BAD_RESPONSE', '上游未返回任务编号');

  onProgress?.(10);
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(8000);
    const operation = await requestJson(`${joinUrl(baseUrl, `/${operationName}`)}?key=${key}`, {
      timeout: 60000
    });
    if (operation.error) {
      throw new ProviderError('UPSTREAM_ERROR', operation.error.message || '视频生成失败');
    }
    if (operation.done) {
      const sample = operation.response?.generateVideoResponse?.generatedSamples?.[0]
        || operation.response?.generatedVideos?.[0];
      const uri = sample?.video?.uri || sample?.video?.url;
      if (!uri) throw new ProviderError('EMPTY_OUTPUT', '上游没有返回视频地址');
      return {
        videos: [{ url: uri, headers: { 'x-goog-api-key': apiKey } }],
        usage: null,
        raw: operation
      };
    }
    const percent = Number(operation.metadata?.progressPercent ?? operation.metadata?.progress_percent);
    if (Number.isFinite(percent)) onProgress?.(Math.min(60 + percent * 0.35, 95));
  }
  throw new ProviderError('TIMEOUT', '视频生成超时（超过 10 分钟）');
}

module.exports = { chat, image, video, testKey };
