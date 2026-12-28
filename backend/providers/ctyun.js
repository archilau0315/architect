/**
 * 天翼云息壤（MaaS）适配器
 *
 * 协议与 OpenAI 兼容，但有两处差异，不能直接复用 openaiCompatible：
 * 1) 网关不提供 /models，连通性自测改为"用最小对话试目录里的模型"；
 * 2) 真实错误原因藏在 detail 字段里（有时是嵌套的 JSON 字符串），需要拆出来给人看。
 */
const { ProviderError } = require('./http');
const { findBuiltin } = require('./catalog');

const DEFAULT_TIMEOUT = 120000;

/** 把上游错误体还原成一句人话 */
function unwrapMessage(text) {
  try {
    const data = JSON.parse(text);
    const detail = data?.detail;
    if (typeof detail === 'string') {
      try {
        const inner = JSON.parse(detail);
        const msg = inner?.error?.message || inner?.message;
        if (msg) return String(msg);
      } catch {
        return detail;
      }
    }
    const msg = data?.error?.message || data?.message;
    if (msg && msg !== 'INVOKE_MODEL_ERROR') return String(msg);
    return String(text).slice(0, 200);
  } catch {
    return String(text || '').slice(0, 200);
  }
}

function mapStatus(status) {
  if (status === 401 || status === 403) return 'INVALID_KEY';
  if (status === 404) return 'MODEL_NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  return 'UPSTREAM_ERROR';
}

async function post(baseUrl, apiKey, path, body, timeout = DEFAULT_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(`${String(baseUrl).replace(/\/+$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await res.text();
    if (!res.ok) throw new ProviderError(mapStatus(res.status), unwrapMessage(text), res.status);
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError('BAD_RESPONSE', '上游返回了非 JSON 内容', res.status);
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err?.name === 'AbortError') throw new ProviderError('TIMEOUT', '上游响应超时');
    throw new ProviderError('NETWORK_ERROR', err?.message || '网络请求失败');
  } finally {
    clearTimeout(timer);
  }
}

/** 目录里声明的模型 ID，用于自测 */
function catalogModels() {
  const builtin = findBuiltin('ctyun');
  return (builtin?.models || []).map((item) => item.id);
}

async function chat({ baseUrl, apiKey, model, messages, temperature = 0.7, maxTokens = 2048, jsonMode = false }) {
  if (!model) throw new ProviderError('BAD_REQUEST', '缺少模型 ID');
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ProviderError('BAD_REQUEST', 'messages 不能为空');
  }

  const body = {
    model,
    messages: messages.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : 'user',
      content: msg.content
    })),
    temperature,
    stream: false
  };
  if (maxTokens) body.max_tokens = maxTokens;
  if (jsonMode) body.response_format = { type: 'json_object' };

  const data = await post(baseUrl, apiKey, '/chat/completions', body);
  const choice = data?.choices?.[0];
  let text = choice?.message?.content;
  if (Array.isArray(text)) text = text.map((part) => part?.text || '').join('');
  if (typeof text !== 'string' || !text) text = choice?.message?.reasoning;
  if (typeof text !== 'string' || !text) {
    throw new ProviderError('EMPTY_OUTPUT', '上游没有返回文本内容');
  }

  const usage = data?.usage
    ? {
        promptTokens: data.usage.prompt_tokens ?? null,
        completionTokens: data.usage.completion_tokens ?? null,
        totalTokens: data.usage.total_tokens ?? null
      }
    : null;

  return { text, finishReason: choice?.finish_reason || null, usage, raw: data };
}

/**
 * 连通性自测
 * 网关上 /models 恒返回"AppKey不存在"，不能用作探活；
 * 改为依次用目录里的模型做一次 1 token 对话，命中即算通过。
 */
async function testKey({ baseUrl, apiKey }) {
  const models = catalogModels();
  if (models.length === 0) throw new ProviderError('BAD_REQUEST', '目录里没有可测试的模型');

  let lastErr = null;
  for (const model of models.slice(0, 3)) {
    try {
      await post(
        baseUrl,
        apiKey,
        '/chat/completions',
        { model, messages: [{ role: 'user', content: '你好' }], max_tokens: 8, stream: false },
        45000
      );
      return {
        ok: true,
        modelCount: models.length,
        sample: models.slice(0, 10),
        models,
        verifiedModel: model
      };
    } catch (err) {
      lastErr = err;
      if (err.code === 'INVALID_KEY' || err.code === 'NETWORK_ERROR' || err.code === 'TIMEOUT') throw err;
    }
  }

  const hint = '密钥可以通过鉴权，但目录里的模型在当前账号下未开通或未授权，请到息壤控制台的「服务组」里开通模型';
  if (lastErr && lastErr.code === 'UPSTREAM_ERROR') {
    throw new ProviderError('MODEL_NOT_ACTIVATED', `${hint}（上游返回：${lastErr.message}）`, lastErr.status);
  }
  throw lastErr || new ProviderError('MODEL_NOT_ACTIVATED', hint);
}

module.exports = { chat, testKey };
