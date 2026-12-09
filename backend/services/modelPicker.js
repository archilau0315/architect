/**
 * 选择用户可用的对话模型：优先员工绑定，其次第一个可用厂商
 */
const db = require('../db');
const providerRegistry = require('./providerRegistry');

async function chooseProvider(userId, agent = null) {
  const [keys] = await db.query('SELECT provider_key FROM kbit_user_api_keys WHERE user_id = ?', [userId]);
  const userKeys = new Set(keys.map((row) => row.provider_key));

  if (agent?.provider_key && userKeys.has(agent.provider_key)) {
    const provider = await providerRegistry.getProvider(agent.provider_key, userId);
    const model = agent.model_pref || provider?.models.find((m) => m.capabilities.includes('chat'))?.id;
    if (provider && model) return { providerKey: agent.provider_key, model };
  }

  for (const key of keys) {
    const provider = await providerRegistry.getProvider(key.provider_key, userId);
    const model = provider?.models.find((m) => m.capabilities.includes('chat'))?.id;
    if (model) return { providerKey: key.provider_key, model };
  }
  const envKey = process.env.OPENROUTER_API_KEY;
  if (envKey) {
    return { providerKey: 'openrouter', model: process.env.OPENROUTER_DEFAULT_MODEL || 'deepseek/deepseek-chat' };
  }

  return null;
}

module.exports = { chooseProvider };
