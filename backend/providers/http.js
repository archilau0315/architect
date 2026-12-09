/**
 * Provider 通用 HTTP 工具：统一超时、错误码与响应解析
 * 所有厂商适配器都通过这里访问上游，保证错误语义一致。
 */

class ProviderError extends Error {
  constructor(code, message, status = 0, detail = null) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

function joinUrl(baseUrl, path) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
}

/** 把上游 HTTP 状态翻译成稳定的业务错误码 */
function mapHttpError(status, bodyText) {
  let message = '';
  try {
    const data = typeof bodyText === 'string' ? JSON.parse(bodyText) : bodyText;
    message = data?.error?.message || data?.message || data?.error || '';
  } catch {
    message = typeof bodyText === 'string' ? bodyText.slice(0, 300) : '';
  }

  const byStatus = {
    400: ['BAD_REQUEST', '请求参数被上游拒绝'],
    401: ['INVALID_KEY', '密钥无效或已过期'],
    402: ['INSUFFICIENT_BALANCE', '账户余额不足'],
    403: ['FORBIDDEN', '密钥无该模型权限'],
    404: ['MODEL_NOT_FOUND', '模型不存在或接口路径不对'],
    413: ['PAYLOAD_TOO_LARGE', '请求内容过大'],
    429: ['RATE_LIMITED', '上游限流，请稍后重试'],
    500: ['UPSTREAM_ERROR', '上游服务异常'],
    502: ['UPSTREAM_ERROR', '上游网关异常'],
    503: ['UPSTREAM_ERROR', '上游服务不可用'],
    504: ['UPSTREAM_ERROR', '上游响应超时']
  };
  const [code, fallback] = byStatus[status] || ['UPSTREAM_ERROR', '上游请求失败'];
  return new ProviderError(code, message || fallback, status);
}

async function requestJson(url, options = {}) {
  const { method = 'GET', headers = {}, body = null, timeout = 120000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    const text = await response.text();
    if (!response.ok) {
      throw mapHttpError(response.status, text);
    }
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError('BAD_RESPONSE', '上游返回了非 JSON 内容', response.status);
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err?.name === 'AbortError') {
      throw new ProviderError('TIMEOUT', '上游响应超时', 0);
    }
    throw new ProviderError('NETWORK_ERROR', err?.message || '网络请求失败', 0);
  } finally {
    clearTimeout(timer);
  }
}

/** multipart/form-data 请求（图片编辑等需要上传文件的上游接口） */
async function requestForm(url, options = {}) {
  const { method = 'POST', headers = {}, fields = {}, files = [], timeout = 120000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') form.append(key, String(value));
    });
    files.forEach((file) => {
      const blob = new Blob([file.buffer], { type: file.contentType || 'application/octet-stream' });
      form.append(file.name, blob, file.filename || 'file');
    });

    const response = await fetch(url, { method, headers, body: form, signal: controller.signal });
    const text = await response.text();
    if (!response.ok) throw mapHttpError(response.status, text);
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError('BAD_RESPONSE', '上游返回了非 JSON 内容', response.status);
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err?.name === 'AbortError') throw new ProviderError('TIMEOUT', '上游响应超时', 0);
    throw new ProviderError('NETWORK_ERROR', err?.message || '网络请求失败', 0);
  } finally {
    clearTimeout(timer);
  }
}

/** 下载二进制内容（视频等），返回 Buffer */
async function fetchBinary(url, options = {}) {
  const { headers = {}, timeout = 180000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (!response.ok) {
      throw mapHttpError(response.status, await response.text().catch(() => ''));
    }
    const arrayBuffer = await response.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
      throw new ProviderError('EMPTY_OUTPUT', '上游返回了空文件');
    }
    return Buffer.from(arrayBuffer);
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err?.name === 'AbortError') throw new ProviderError('TIMEOUT', '文件下载超时', 0);
    throw new ProviderError('NETWORK_ERROR', err?.message || '文件下载失败', 0);
  } finally {
    clearTimeout(timer);
  }
}

/** 统一用量字段，缺失时返回 null */
function normalizeUsage(usage) {
  if (!usage) return null;
  return {
    promptTokens: usage.prompt_tokens ?? usage.input_tokens ?? null,
    completionTokens: usage.completion_tokens ?? usage.output_tokens ?? null,
    totalTokens: usage.total_tokens ?? null
  };
}

module.exports = { ProviderError, joinUrl, requestJson, requestForm, fetchBinary, normalizeUsage };
