/**
 * 厂商注册表服务：内置目录 + 数据库自定义厂商 + 用户密钥状态
 * 数据库未迁移时自动降级为内置目录，保证旧环境不报错。
 */
const crypto = require('crypto');
const db = require('../db');
const { BUILTIN_PROVIDERS, findBuiltin } = require('../providers/catalog');

/** 自定义厂商模型清单统一成 {id,label,capabilities} */
function normalizeModels(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      if (typeof item === 'string') return { id: item, label: item, capabilities: ['chat'] };
      if (item && item.id) {
        return {
          id: item.id,
          label: item.label || item.id,
          capabilities: Array.isArray(item.capabilities) && item.capabilities.length ? item.capabilities : ['chat']
        };
      }
      return null;
    })
    .filter(Boolean);
}

function parseMeta(json) {
  if (!json) return {};
  try {
    return typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return {};
  }
}

/** 从数据库读取厂商；不存在返回 null */
async function getProviderRow(providerKey, userId) {
  try {
    const [rows] = await db.query(
      'SELECT * FROM kbit_provider_registry WHERE provider_key = ? LIMIT 1',
      [providerKey]
    );
    const row = rows[0];
    if (!row) return null;
    if (!Number(row.is_builtin) && row.owner_user_id && row.owner_user_id !== userId) {
      return null;
    }
    return row;
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return null;
    throw err;
  }
}

/** 统一结构：数据库行 → 业务对象 */
function toProvider(row) {
  const meta = parseMeta(row.meta_json);
  const builtin = findBuiltin(row.provider_key);
  const liveModels = normalizeModels(meta.models);
  const useLive = liveModels.length > 0 && Boolean(meta.modelsRefreshedAt);
  return {
    key: row.provider_key,
    name: row.name,
    protocol: row.protocol,
    baseUrl: row.base_url,
    isBuiltin: Boolean(Number(row.is_builtin)),
    platform: Boolean(builtin?.platform),
    docsUrl: builtin?.docsUrl || null,
    models: liveModels.length > 0 ? liveModels : builtin ? builtin.models : [],
    modelsSource: useLive ? 'live' : 'catalog'
  };
}

async function getProvider(providerKey, userId) {
  const row = await getProviderRow(providerKey, userId);
  if (row) return toProvider(row);

  const builtin = findBuiltin(providerKey);
  if (builtin) {
    return { ...builtin, isBuiltin: true, models: builtin.models };
  }
  return null;
}

/** 当前用户的密钥配置状态（只返回掩码，不返回明文） */
async function getKeyStatuses(userId) {
  try {
    const [rows] = await db.query(
      'SELECT provider_key, key_hint, status, last_checked_at FROM kbit_user_api_keys WHERE user_id = ?',
      [userId]
    );
    const map = {};
    rows.forEach((row) => {
      map[row.provider_key] = {
        configured: true,
        hint: row.key_hint,
        status: row.status,
        lastCheckedAt: row.last_checked_at
      };
    });
    // 开发阶段：OpenRouter 允许用 env 兜底，无需在界面配 Key
    if (process.env.OPENROUTER_API_KEY && !map.openrouter) {
      map.openrouter = { configured: true, hint: 'env', status: 'active' };
    }
    return map;
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return {};
    throw err;
  }
}

/** 厂商列表：内置 + 用户自定义，附带密钥状态与已缓存的动态模型 */
async function listProviders(userId) {
  const keyStatuses = await getKeyStatuses(userId);

  let builtinMeta = new Map();
  try {
    const [rows] = await db.query('SELECT provider_key, meta_json FROM kbit_provider_registry WHERE is_builtin = 1');
    builtinMeta = new Map(rows.map((row) => [row.provider_key, parseMeta(row.meta_json)]));
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  let customRows = [];
  try {
    const [rows] = await db.query(
      'SELECT * FROM kbit_provider_registry WHERE is_builtin = 0 AND owner_user_id = ? ORDER BY created_at ASC',
      [userId]
    );
    customRows = rows;
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  const list = BUILTIN_PROVIDERS.map((provider) => {
    const meta = builtinMeta.get(provider.key) || {};
    const liveModels = normalizeModels(meta.models);
    const useLive = liveModels.length > 0 && Boolean(meta.modelsRefreshedAt);
    return {
      ...provider,
      models: liveModels.length > 0 ? liveModels : provider.models,
      modelsSource: useLive ? 'live' : 'catalog',
      modelsRefreshedAt: meta.modelsRefreshedAt || null,
      isBuiltin: true,
      platform: Boolean(provider.platform),
      keyStatus: provider.platform
        ? { configured: true, hint: '平台试用', status: 'active' }
        : keyStatuses[provider.key] || { configured: false }
    };
  });

  customRows.forEach((row) => {
    const provider = toProvider(row);
    list.push({ ...provider, keyStatus: keyStatuses[provider.key] || { configured: false } });
  });

  return list;
}

/** 新建自定义厂商（OpenAI 兼容协议） */
async function createCustomProvider({ userId, name, baseUrl, models }) {
  const providerKey = `custom_${crypto.randomBytes(6).toString('hex')}`;
  const meta = { models: normalizeModels(models) };
  await db.query(
    `INSERT INTO kbit_provider_registry
      (provider_key, name, protocol, base_url, is_builtin, owner_user_id, meta_json)
     VALUES (?, ?, 'openai', ?, 0, ?, ?)`,
    [providerKey, name, baseUrl, userId, JSON.stringify(meta)]
  );
  const row = await getProviderRow(providerKey, userId);
  return row ? toProvider(row) : null;
}

/** 删除自定义厂商（内置厂商不可删） */
async function deleteCustomProvider(providerKey, userId) {
  const [result] = await db.query(
    'DELETE FROM kbit_provider_registry WHERE provider_key = ? AND is_builtin = 0 AND owner_user_id = ?',
    [providerKey, userId]
  );
  return result.affectedRows > 0;
}

module.exports = {
  getProvider,
  listProviders,
  getKeyStatuses,
  createCustomProvider,
  deleteCustomProvider,
  normalizeModels
};
