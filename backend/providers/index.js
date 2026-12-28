/**
 * Provider 适配层入口：按协议分发，业务侧不感知厂商差异
 */
const openaiCompatible = require('./openaiCompatible');
const google = require('./google');
const anthropic = require('./anthropic');
const agnes = require('./agnes');
const ctyun = require('./ctyun');
const { ProviderError } = require('./http');

const ADAPTERS = {
  openai: openaiCompatible,
  google,
  anthropic,
  agnes,
  ctyun
};

function getAdapter(protocol) {
  const adapter = ADAPTERS[protocol];
  if (!adapter) {
    throw new ProviderError('UNSUPPORTED_PROTOCOL', `暂不支持该厂商协议：${protocol || '未知'}`);
  }
  return adapter;
}

async function chat(provider, apiKey, params) {
  const adapter = getAdapter(provider.protocol);
  return adapter.chat({ baseUrl: provider.baseUrl, apiKey, ...params });
}

async function image(provider, apiKey, params) {
  const adapter = getAdapter(provider.protocol);
  return adapter.image({ baseUrl: provider.baseUrl, apiKey, ...params });
}

async function video(provider, apiKey, params) {
  const adapter = getAdapter(provider.protocol);
  if (typeof adapter.video !== 'function') {
    throw new ProviderError(
      'UNSUPPORTED_PROTOCOL',
      '该厂商协议暂不支持视频生成'
    );
  }
  return adapter.video({ baseUrl: provider.baseUrl, apiKey, ...params });
}

async function testConnection(provider, apiKey) {
  const adapter = getAdapter(provider.protocol);
  return adapter.testKey({ baseUrl: provider.baseUrl, apiKey });
}

module.exports = { chat, image, video, testConnection, getAdapter, ProviderError };
