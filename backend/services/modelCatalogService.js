/**
 * 模型目录：用用户自己的 Key 拉上游 /models，推断能力并缓存到厂商注册表。
 * 只在手动刷新时调用，不在每次列表请求里打上游。
 */
const db = require('../db');
const providerRegistry = require('./providerRegistry');
const keyVault = require('./keyVault');
const adapters = require('../providers');

function inferCapabilities(modelId) {
  const id = String(modelId || '').toLowerCase();
  const has = (re) => re.test(id);

  if (has(/embed/)) return ['embedding'];

  const caps = [];

  if (has(/sora|veo|kling|seedance|runway|pika|video|wanx|hunyuan.*video/)) caps.push('video');
  if (has(/dall-e|dall·e|gpt-image|imagen|flux|stable-diffusion|sd-|cogview|seedream|midjourney|kolors|image/)) caps.push('image');
  if (has(/vision|vl\b|gpt-4o|gpt-5|gemini|claude-3|claude-4|llava|pixtral/)) caps.push('vision');
  if (has(/chat|gpt|claude|gemini|deepseek|qwen|llama|glm|moonshot|kimi|o1|o3|reasoner/)) caps.push('chat');

  if (caps.length === 0) caps.push('chat');
  return Array.from(new Set(caps));
}

function parseMeta(json) {
  if (!json) return {};
  try {
    return typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return {};
  }
}

/**
 * 刷新某厂商的模型清单。
 * 返回 { models, count, source: 'live' }，失败抛出带 code 的错误。
 */
async function refreshModels(userId, providerKey) {
  const provider = await providerRegistry.getProvider(providerKey, userId);
  if (!provider) {
    throw Object.assign(new Error('厂商不存在'), { code: 'PROVIDER_NOT_FOUND' });
  }

  const [keyRows] = await db.query(
    'SELECT * FROM kbit_user_api_keys WHERE user_id = ? AND provider_key = ? LIMIT 1',
    [userId, providerKey]
  );
  if (keyRows.length === 0) {
    throw Object.assign(new Error('请先为该厂商配置密钥'), { code: 'KEY_NOT_CONFIGURED' });
  }

  const apiKey = keyVault.decrypt({
    cipher: keyRows[0].key_cipher,
    iv: keyRows[0].key_iv,
    tag: keyRows[0].key_tag
  });

  let result;
  try {
    result = await adapters.testConnection(provider, apiKey);
  } catch (err) {
    throw Object.assign(new Error(err.message || '拉取模型失败'), { code: err.code || 'MODEL_LIST_FAILED' });
  }

  const ids = Array.isArray(result.models) && result.models.length
    ? result.models
    : Array.isArray(result.sample)
      ? result.sample
      : [];

  if (ids.length === 0) {
    throw Object.assign(new Error('上游没有返回模型清单'), { code: 'NO_MODELS' });
  }

  const models = ids.map((id) => ({ id, label: id, capabilities: inferCapabilities(id) }));

  try {
    const [rows] = await db.query(
      'SELECT meta_json FROM kbit_provider_registry WHERE provider_key = ? LIMIT 1',
      [providerKey]
    );
    const meta = { ...parseMeta(rows[0]?.meta_json), models, modelsRefreshedAt: new Date().toISOString() };
    if (rows.length > 0) {
      await db.query('UPDATE kbit_provider_registry SET meta_json = ? WHERE provider_key = ?', [
        JSON.stringify(meta),
        providerKey
      ]);
    }
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[ModelCatalog] 缓存模型失败:', err.message);
    }
  }

  return { models, count: models.length, source: 'live' };
}

module.exports = { refreshModels, inferCapabilities };
