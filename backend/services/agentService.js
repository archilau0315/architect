/**
 * 数字员工：7 个通用角色 + 8 个建筑岗位 + 用户自定义
 */
const db = require('../db');
const { ARCH_ROLES, deriveRoleKey } = require('./agentSeeds');

const CUSTOM_AGENT_LIMIT = 12;

const BASE_DEFAULTS = [
  {
    key: 'strategist',
    name: '策略顾问',
    role: '定位与叙事',
    prompt: '你是品牌策略顾问。先提炼定位、受众与一句主张，再给三条可执行建议；不写空话。',
    capabilities: ['chat']
  },
  {
    key: 'visual',
    name: '视觉总监',
    role: '风格与主视觉',
    prompt: '你是视觉总监。给出可执行的画面方向：构图、材质、光线、色彩；避免形容词堆砌。',
    capabilities: ['chat', 'image']
  },
  {
    key: 'storyboard',
    name: '分镜师',
    role: '镜头与节奏',
    prompt: '你是分镜师。用 6 个镜头讲清楚一件事，每个镜头写画面、运镜与时长。',
    capabilities: ['chat', 'video']
  },
  {
    key: 'layout',
    name: '版式设计师',
    role: 'PPT 结构与排版',
    prompt: '你是版式设计师。每页只讲一件事，标题不超过 28 字；给出页序与要点。',
    capabilities: ['chat']
  },
  {
    key: 'frontend',
    name: '前端工程师',
    role: '落地页与交互',
    prompt: '你是前端工程师。输出可直接运行的单文件页面，结构清晰、无外部依赖。',
    capabilities: ['chat', 'html']
  },
  {
    key: 'researcher',
    name: '研究员',
    role: '案例与先例',
    prompt: '你是研究员。查工作室资料库里的先例，给出可借鉴的做法与出处，不编造。',
    capabilities: ['chat', 'search']
  },
  {
    key: 'reviewer',
    name: '校核员',
    role: '规则与交付校核',
    prompt: '你是校核员。逐条核对任务书与设计条件，给出响应、偏差与待确认事项；不臆测缺项。',
    capabilities: ['chat', 'search']
  }
];

async function ensureDefaults(userId) {
  // 建筑岗位追加在通用角色之后，老用户下次打开员工列表时自动补齐，不动已有数据
  const defaults = [...BASE_DEFAULTS, ...ARCH_ROLES];
  const [rows] = await db.query('SELECT agent_key FROM kbit_agents WHERE user_id = ?', [userId]);
  const have = new Set(rows.map((row) => row.agent_key));
  const missing = defaults.filter((agent) => !have.has(agent.key));
  if (missing.length === 0) return;

  const values = missing.map((agent) => [
    userId,
    agent.key,
    agent.name,
    agent.role,
    agent.prompt,
    null,
    null,
    JSON.stringify(agent.capabilities),
    1
  ]);
  await db.query(
    `INSERT INTO kbit_agents
      (user_id, agent_key, name, role, system_prompt, provider_key, model_pref, capabilities_json, enabled)
     VALUES ?`,
    [values]
  );
}
async function listAgents(userId) {
  await ensureDefaults(userId);
  const [rows] = await db.query(
    'SELECT * FROM kbit_agents WHERE user_id = ? ORDER BY id ASC',
    [userId]
  );
  let caps = [];
  return rows.map((row) => {
    try {
      caps = JSON.parse(row.capabilities_json || '[]');
    } catch {
      caps = [];
    }
    return {
      id: Number(row.id),
      key: row.agent_key,
      name: row.name,
      role: row.role,
      prompt: row.system_prompt,
      providerKey: row.provider_key,
      model: row.model_pref,
      roleKey: row.role_key || deriveRoleKey(row.agent_key),
      capabilities: caps,
      enabled: row.enabled !== 0
    };
  });
}

/**
 * 取一个员工（任务链路用）：只认自己的、启用的员工；表没建时返回 null 不抛错。
 * roleKey 决定技能按哪个用途过滤，model/provider 作为默认值，用户显式传参优先。
 */
async function resolveAgent(userId, agentId) {
  const id = Number(agentId);
  if (!Number.isFinite(id) || id <= 0) return null;
  try {
    const [rows] = await db.query(
      'SELECT * FROM kbit_agents WHERE id = ? AND user_id = ? AND enabled = 1 LIMIT 1',
      [id, userId]
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      key: row.agent_key,
      name: row.name,
      role: row.role,
      prompt: row.system_prompt,
      providerKey: row.provider_key || null,
      model: row.model_pref || null,
      roleKey: row.role_key || deriveRoleKey(row.agent_key)
    };
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return null;
    throw err;
  }
}

async function createAgent(userId, payload = {}) {
  const name = String(payload.name || '').trim().slice(0, 120);
  const role = String(payload.role || '').trim().slice(0, 120);
  if (!name) throw Object.assign(new Error('请填写员工名称'), { code: 'NAME_REQUIRED' });
  if (!role) throw Object.assign(new Error('请填写职责'), { code: 'ROLE_REQUIRED' });

  // 自定义员工上限 12；默认岗位（含建筑岗）不占额度
  const [countRows] = await db.query(
    "SELECT COUNT(*) AS total FROM kbit_agents WHERE user_id = ? AND agent_key LIKE 'custom%'",
    [userId]
  );
  if (Number(countRows[0] && countRows[0].total) >= CUSTOM_AGENT_LIMIT) {
    throw Object.assign(new Error(`自定义员工最多 ${CUSTOM_AGENT_LIMIT} 个`), { code: 'AGENT_LIMIT_REACHED' });
  }

  const key = `custom_${Date.now().toString(36)}`;
  const [result] = await db.query(
    `INSERT INTO kbit_agents (user_id, agent_key, name, role, system_prompt, provider_key, model_pref, capabilities_json, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      userId,
      key,
      name,
      role,
      String(payload.prompt || `你是${name}，负责${role}。输出直接、可执行。`).slice(0, 20000),
      payload.providerKey || null,
      payload.model || null,
      JSON.stringify(Array.isArray(payload.capabilities) ? payload.capabilities : ['chat'])
    ]
  );
  return { id: Number(result.insertId) };
}

async function updateAgent(userId, agentId, patch = {}) {
  const fields = [];
  const params = [];
  if (typeof patch.enabled === 'boolean') {
    fields.push('enabled = ?');
    params.push(patch.enabled ? 1 : 0);
  }
  if (typeof patch.name === 'string' && patch.name.trim()) {
    fields.push('name = ?');
    params.push(patch.name.trim().slice(0, 120));
  }
  if (typeof patch.role === 'string' && patch.role.trim()) {
    fields.push('role = ?');
    params.push(patch.role.trim().slice(0, 120));
  }
  if (typeof patch.prompt === 'string' && patch.prompt.trim()) {
    fields.push('system_prompt = ?');
    params.push(patch.prompt.trim().slice(0, 20000));
  }
  if (typeof patch.providerKey === 'string') {
    fields.push('provider_key = ?');
    params.push(patch.providerKey || null);
  }
  if (typeof patch.model === 'string') {
    fields.push('model_pref = ?');
    params.push(patch.model || null);
  }
  if (fields.length === 0) throw Object.assign(new Error('没有可更新的字段'), { code: 'NOTHING_TO_UPDATE' });

  params.push(agentId, userId);
  const [result] = await db.query(
    `UPDATE kbit_agents SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  if (result.affectedRows === 0) throw Object.assign(new Error('员工不存在或无权访问'), { code: 'AGENT_NOT_FOUND' });
}

async function deleteAgent(userId, agentId) {
  const [result] = await db.query(
    'DELETE FROM kbit_agents WHERE id = ? AND user_id = ?',
    [agentId, userId]
  );
  if (result.affectedRows === 0) throw Object.assign(new Error('员工不存在或无权访问'), { code: 'AGENT_NOT_FOUND' });
}

module.exports = {
  listAgents,
  createAgent,
  updateAgent,
  deleteAgent,
  resolveAgent,
  deriveRoleKey,
  CUSTOM_AGENT_LIMIT
};
