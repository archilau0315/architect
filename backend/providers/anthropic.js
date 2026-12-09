/**
 * Anthropic 原生协议适配器（Messages API）
 * 说明：图片仅支持 base64 data URL；公网图片地址会被降级为文字占位。
 */
const { joinUrl, requestJson, normalizeUsage, ProviderError } = require('./http');

const API_VERSION = '2023-06-01';

function toBlocks(content) {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return [];
  const blocks = [];
  content.forEach((item) => {
    if (!item) return;
    if (item.type === 'text' && item.text) {
      blocks.push({ type: 'text', text: item.text });
    } else if (item.type === 'image_url') {
      const value = String(item.image_url?.url || item.image_url || '');
      const match = value.match(/^data:([^;]+);base64,(.*)$/);
      if (match) {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } });
      } else {
        blocks.push({ type: 'text', text: `[图片] ${value}` });
      }
    }
  });
  return blocks;
}

async function chat({ baseUrl, apiKey, model, messages, temperature = 0.7, maxTokens = 2048 }) {
  if (!model) throw new ProviderError('BAD_REQUEST', '缺少模型 ID');
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ProviderError('BAD_REQUEST', 'messages 不能为空');
  }

  const systemTexts = [];
  const chatMessages = [];
  messages.forEach((msg) => {
    if (msg.role === 'system') {
      systemTexts.push(typeof msg.content === 'string' ? msg.content : toBlocks(msg.content).map((b) => b.text || '').join('\n'));
      return;
    }
    chatMessages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: toBlocks(msg.content) });
  });

  const body = { model, max_tokens: maxTokens, temperature, messages: chatMessages };
  const system = systemTexts.filter(Boolean).join('\n');
  if (system) body.system = system;

  const data = await requestJson(joinUrl(baseUrl, '/messages'), {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': API_VERSION },
    body,
    timeout: 180000
  });

  const text = (data.content || []).map((block) => block.text || '').join('').trim();
  if (!text) throw new ProviderError('EMPTY_OUTPUT', '上游没有返回文本内容');

  return {
    text,
    finishReason: data.stop_reason || null,
    usage: normalizeUsage(data.usage),
    raw: data
  };
}

/** Anthropic 不提供生图接口 */
async function image() {
  throw new ProviderError('UNSUPPORTED', 'Anthropic 暂不提供生图能力');
}

async function testKey({ baseUrl, apiKey }) {
  const data = await requestJson(joinUrl(baseUrl, '/models'), {
    method: 'GET',
    headers: { 'x-api-key': apiKey, 'anthropic-version': API_VERSION },
    timeout: 20000
  });
  const models = Array.isArray(data.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
  return { ok: true, modelCount: models.length, sample: models.slice(0, 10), models: models.slice(0, 200) };
}

module.exports = { chat, image, testKey };
