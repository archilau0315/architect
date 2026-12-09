/**
 * OpenAI 兼容协议适配器
 * 覆盖：OpenAI、OpenRouter、DeepSeek、Moonshot、智谱、硅基流动、自定义 Base URL
 */
const { joinUrl, requestJson, normalizeUsage, ProviderError } = require('./http');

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

async function image({ baseUrl, apiKey, model, prompt, size = '1024x1024', n = 1 }) {
  if (!prompt) throw new ProviderError('BAD_REQUEST', '提示词不能为空');

  const data = await requestJson(joinUrl(baseUrl, '/images/generations'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: { model, prompt, n, size }
  });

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

/** 连通性自测：读取模型清单，不消耗生成额度 */
async function testKey({ baseUrl, apiKey }) {
  const data = await requestJson(joinUrl(baseUrl, '/models'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: 20000
  });
  const models = Array.isArray(data.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
  return { ok: true, modelCount: models.length, sample: models.slice(0, 10) };
}

module.exports = { chat, image, testKey };
