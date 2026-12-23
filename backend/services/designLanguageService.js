/**
 * 设计语言库（改造方案 E6）
 *
 * 一句话：风格不再靠"图片像"，而是四类可继承的规则——
 * 既能编译成提示词前缀（E2.3 的【风格与设计语言】输入位），也能编译成验收清单（复用技能 rules 校验范式）。
 * 降级原则：表没建、列缺失时一律当作"没有设计语言"，不抛错、不影响既有任务。
 */
const db = require('../db');
const skillService = require('./skillService');

const SCOPES = ['company', 'project'];
const MAX_ITEMS = 30;
const MAX_TEXT = 400;
const MAX_ITEM = 60;
const MAX_RULES = 20;
const MAX_DEPTH = 3;
const RULE_TYPES = ['contains', 'notContains', 'regex', 'min'];

/** 四类字段：顺序即提示词输出顺序 */
const GROUPS = [
  { key: 'materials', label: '材质与构造', fields: [
    { key: 'materials', label: '常用材料' }, { key: 'construction', label: '构造做法' }, { key: 'details', label: '节点习惯' }
  ] },
  { key: 'palette', label: '色彩体系', fields: [
    { key: 'primary', label: '主色' }, { key: 'secondary', label: '辅色' }, { key: 'neutral', label: '黑白灰比例' }, { key: 'usage', label: '用色规则' }
  ] },
  { key: 'expression', label: '表达习惯', fields: [
    { key: 'composition', label: '构图偏好' }, { key: 'lighting', label: '光线' }, { key: 'lens', label: '镜头' }, { key: 'density', label: '图面密度' }
  ] },
  { key: 'constraints', label: '规范约束', fields: [
    { key: 'must', label: '必须出现', list: true }, { key: 'never', label: '禁止出现', list: true }
  ] }
];
const GROUP_KEYS = GROUPS.map((group) => group.key);

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

/** 缺表/缺列判定：升级前的老库直接降级，不当故障 */
function isMissing(err) {
  if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_UNKNOWN_TABLE'].includes(err && err.code)) return true;
  return /doesn't exist|Unknown column|no such table/i.test(String((err && err.message) || ''));
}

function textOf(value, max) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').trim().slice(0, max);
}

/** 清单字段：数组或分隔符字符串都接受，去重、去空、限量 */
function listOf(value) {
  const raw = Array.isArray(value) ? value : String(value == null ? '' : value).split(/[\n,，、;；]/);
  const list = raw.map((item) => textOf(item, MAX_ITEM)).filter(Boolean);
  return Array.from(new Set(list)).slice(0, MAX_ITEMS);
}

function emptyGroups() {
  return { materials: {}, palette: {}, expression: {}, constraints: { must: [], never: [] } };
}

/** 单类字段归一：只留已知字段，空值不落库 */
function normalizeGroup(key, value) {
  const group = GROUPS.find((item) => item.key === key);
  const out = {};
  if (!group || !value || typeof value !== 'object') return out;
  group.fields.forEach((field) => {
    const raw = value[field.key];
    if (raw == null) return;
    if (field.list) {
      const list = listOf(raw);
      if (list.length > 0) out[field.key] = list;
      return;
    }
    const text = textOf(raw, MAX_TEXT);
    if (text) out[field.key] = text;
  });
  return out;
}

/** 验收规则归一：与技能 rules 同一形态（type/value/message） */
function normalizeRules(value) {
  return (Array.isArray(value) ? value : [])
    .filter((rule) => rule && RULE_TYPES.includes(rule.type) && rule.value != null && String(rule.value) !== '')
    .map((rule) => ({
      type: rule.type,
      value: rule.value,
      message: textOf(rule.message, 80) || `${rule.type}:${rule.value}`
    }))
    .slice(0, MAX_RULES);
}

function parseLanguage(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    scope: row.scope || (row.project_id ? 'project' : 'company'),
    projectId: row.project_id ? Number(row.project_id) : null,
    parentId: row.parent_id ? Number(row.parent_id) : null,
    enabled: row.enabled !== 0,
    version: Number(row.version) || 1,
    groups: {
      materials: normalizeGroup('materials', parseJson(row.materials_json, {})),
      palette: normalizeGroup('palette', parseJson(row.palette_json, {})),
      expression: normalizeGroup('expression', parseJson(row.expression_json, {})),
      constraints: normalizeGroup('constraints', parseJson(row.constraints_json, {}))
    },
    rules: normalizeRules(parseJson(row.rules_json, [])),
    updatedAt: row.updated_at
  };
}

/** 继承合并：父级打底、子级非空覆盖；必须/禁止清单取并集（合规项只增不减） */
function mergeLanguage(base, child) {
  const baseGroups = (base && base.groups) || emptyGroups();
  const acc = {
    groups: {
      materials: { ...(baseGroups.materials || {}) },
      palette: { ...(baseGroups.palette || {}) },
      expression: { ...(baseGroups.expression || {}) },
      constraints: {
        must: [...((baseGroups.constraints || {}).must || [])],
        never: [...((baseGroups.constraints || {}).never || [])]
      }
    },
    rules: [...((base && base.rules) || [])]
  };
  if (!child) return acc;

  ['materials', 'palette', 'expression'].forEach((key) => {
    const patch = (child.groups || {})[key] || {};
    Object.keys(patch).forEach((field) => {
      const value = patch[field];
      if (value == null || (typeof value === 'string' && !value) || (Array.isArray(value) && value.length === 0)) return;
      acc.groups[key][field] = value;
    });
  });
  ['must', 'never'].forEach((key) => {
    const extra = ((child.groups || {}).constraints || {})[key] || [];
    acc.groups.constraints[key] = Array.from(new Set([...acc.groups.constraints[key], ...extra])).slice(0, MAX_ITEMS);
  });

  const seen = new Set(acc.rules.map((rule) => `${rule.type}|${rule.value}`));
  (child.rules || []).forEach((rule) => {
    const id = `${rule.type}|${rule.value}`;
    if (seen.has(id) || acc.rules.length >= MAX_RULES) return;
    seen.add(id);
    acc.rules.push(rule);
  });
  return acc;
}

async function listLanguages(userId, { projectId = null } = {}) {
  try {
    const [rows] = projectId
      ? await db.query(
          'SELECT * FROM kbit_design_languages WHERE user_id = ? AND (project_id IS NULL OR project_id = ?) ORDER BY scope, updated_at DESC',
          [userId, projectId]
        )
      : await db.query('SELECT * FROM kbit_design_languages WHERE user_id = ? ORDER BY scope, updated_at DESC', [userId]);
    return rows.map(parseLanguage);
  } catch (err) {
    if (isMissing(err)) return [];
    throw err;
  }
}

async function getLanguage(userId, languageId) {
  if (!languageId) return null;
  try {
    const [rows] = await db.query('SELECT * FROM kbit_design_languages WHERE id = ? AND user_id = ? LIMIT 1', [languageId, userId]);
    return parseLanguage(rows[0]);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}

/**
 * 解析"这次生成该用哪套设计语言"：显式 languageId > 项目级 > 公司级
 * @returns {null|{id,name,scope,projectId,chain,inherited,source,groups,rules}}
 */
async function resolve(userId, { projectId = null, languageId = null } = {}) {
  const explicit = languageId ? await getLanguage(userId, Number(languageId)) : null;
  let target = explicit;
  if (!target && projectId) {
    const all = await listLanguages(userId, { projectId: Number(projectId) });
    target =
      all.find((item) => item.enabled && item.projectId === Number(projectId)) ||
      all.find((item) => item.enabled && !item.projectId) ||
      null;
  }
  // 自动挑选时只认启用的；显式指定时不拦，方便预览已停用的语言
  if (!target) return null;

  // 继承链自下往上收集，最后反转成「公司 → 项目」
  const chain = [];
  const seen = new Set();
  let cursor = target;
  while (cursor && chain.length < MAX_DEPTH && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? await getLanguage(userId, cursor.parentId) : null;
  }

  const merged = chain.reduce((acc, item) => mergeLanguage(acc, item), { groups: emptyGroups(), rules: [] });
  return {
    id: target.id,
    name: target.name,
    scope: target.scope,
    projectId: target.projectId,
    parentId: target.parentId,
    enabled: target.enabled,
    source: explicit ? 'explicit' : target.projectId ? 'project' : 'company',
    inherited: chain.length > 1,
    chain: chain.map((item) => ({ id: item.id, name: item.name, scope: item.scope })),
    groups: merged.groups,
    rules: merged.rules
  };
}

/** 编译成提示词前缀：直接塞进 promptCompiler 的 style 位 */
function toPromptPrefix(resolved) {
  if (!resolved || !resolved.groups) return '';
  const lines = [];
  GROUPS.forEach((group) => {
    const values = resolved.groups[group.key] || {};
    const parts = group.fields
      .filter((field) => (Array.isArray(values[field.key]) ? values[field.key].length > 0 : Boolean(values[field.key])))
      .map((field) => {
        const value = values[field.key];
        return `${field.label}：${Array.isArray(value) ? value.join('、') : value}`;
      });
    if (parts.length > 0) lines.push(`- ${group.label}：${parts.join('；')}`);
  });
  if (lines.length === 0) return '';
  const inherit = resolved.inherited ? `（继承：${resolved.chain.map((item) => item.name).join(' → ')}）` : '';
  return `设计语言：${resolved.name}${inherit}\n${lines.join('\n')}`;
}

/** 编译成验收规则：色值/短要素用 contains，负向清单用 notContains */
function toChecklist(resolved) {
  if (!resolved || !resolved.groups) return [];
  const rules = [];
  const push = (rule) => {
    if (!rule || rules.length >= MAX_RULES) return;
    const id = `${rule.type}|${rule.value}`;
    if (rules.some((item) => `${item.type}|${item.value}` === id)) return;
    rules.push(rule);
  };

  const palette = resolved.groups.palette || {};
  ['primary', 'secondary'].forEach((key) => {
    const label = key === 'primary' ? '主色' : '辅色';
    (String(palette[key] || '').match(/#[0-9a-fA-F]{3,8}/g) || []).forEach((hex) =>
      push({ type: 'contains', value: hex, message: `缺少${label} ${hex}` })
    );
  });

  const constraints = resolved.groups.constraints || {};
  (constraints.must || []).forEach((item) => {
    const hexes = item.match(/#[0-9a-fA-F]{3,8}/g);
    if (hexes) {
      hexes.forEach((hex) => push({ type: 'contains', value: hex, message: `缺少必须要素 ${hex}` }));
      return;
    }
    // 长句容易误报（同一要求换个说法就算缺失），只对短要素做字面校验
    if (item.length <= 20) push({ type: 'contains', value: item, message: `缺少必须要素：${item}` });
  });
  (constraints.never || []).forEach((item) => {
    if (item.length <= 20) push({ type: 'notContains', value: item, message: `出现禁止内容：${item}` });
  });

  (resolved.rules || []).forEach(push);
  return rules;
}

/** 验收：设计语言转成清单贴到产物末尾（与 briefService 的技能校验同一范式） */
async function applyChecklist(userId, { projectId = null, languageId = null, text = '' } = {}) {
  const resolved = await resolve(userId, { projectId, languageId });
  if (!resolved) return { text, results: [] };
  const rules = toChecklist(resolved);
  if (rules.length === 0) return { text, results: [] };

  const failed = skillService.validateRules(rules, text).filter((check) => !check.ok);
  const pass = failed.length === 0;
  const verdict = pass ? '通过' : `未通过（${failed.map((item) => item.message).join('；')}）`;
  return {
    text: `${text}\n\n### 设计语言校验\n\n- ${resolved.name}：${verdict}`,
    results: [{ id: resolved.id, name: resolved.name, pass, failed }]
  };
}

async function saveLanguage(userId, payload = {}) {
  const name = textOf(payload.name, 120);
  if (!name) throw bad('NAME_REQUIRED', '请先填写设计语言名称');
  const projectId = payload.projectId ? Number(payload.projectId) : null;
  const scope = SCOPES.includes(payload.scope) ? payload.scope : projectId ? 'project' : 'company';
  const parentId = payload.parentId ? Number(payload.parentId) : null;
  const source = payload.groups && typeof payload.groups === 'object' ? payload.groups : payload;
  const groups = GROUP_KEYS.reduce((acc, key) => {
    acc[key] = normalizeGroup(key, source[key]);
    return acc;
  }, {});
  const rules = normalizeRules(payload.rules);
  const enabled = payload.enabled === undefined ? 1 : payload.enabled ? 1 : 0;
  const groupParams = [
    JSON.stringify(groups.materials), JSON.stringify(groups.palette),
    JSON.stringify(groups.expression), JSON.stringify(groups.constraints), JSON.stringify(rules)
  ];

  try {
    if (payload.id) {
      const [result] = await db.query(
        `UPDATE kbit_design_languages
            SET name = ?, project_id = ?, scope = ?, parent_id = ?, materials_json = ?, palette_json = ?,
                expression_json = ?, constraints_json = ?, rules_json = ?, enabled = ?, version = version + 1
          WHERE id = ? AND user_id = ?`,
        [name, projectId, scope, parentId, ...groupParams, enabled, Number(payload.id), userId]
      );
      if (result.affectedRows === 0) throw bad('LANGUAGE_NOT_FOUND', '设计语言不存在或无权访问');
      return { id: Number(payload.id) };
    }
    const [result] = await db.query(
      `INSERT INTO kbit_design_languages
        (user_id, project_id, name, scope, parent_id, materials_json, palette_json, expression_json, constraints_json, rules_json, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, projectId, name, scope, parentId, ...groupParams, enabled]
    );
    return { id: Number(result.insertId) };
  } catch (err) {
    if (isMissing(err)) throw bad('LANGUAGE_TABLE_MISSING', '设计语言表未初始化：请先执行 database/p2_design_language.sql');
    throw err;
  }
}

async function deleteLanguage(userId, languageId) {
  try {
    const [result] = await db.query('DELETE FROM kbit_design_languages WHERE id = ? AND user_id = ?', [languageId, userId]);
    if (result.affectedRows === 0) throw bad('LANGUAGE_NOT_FOUND', '设计语言不存在或无权访问');
    // 被继承的父级删掉后，子级退回"只用自己的字段"，不留悬空引用
    await db.query('UPDATE kbit_design_languages SET parent_id = NULL WHERE parent_id = ? AND user_id = ?', [languageId, userId]);
  } catch (err) {
    if (isMissing(err)) throw bad('LANGUAGE_TABLE_MISSING', '设计语言表未初始化：请先执行 database/p2_design_language.sql');
    throw err;
  }
}

module.exports = {
  GROUPS, GROUP_KEYS,
  listLanguages, getLanguage, resolve, saveLanguage, deleteLanguage,
  toPromptPrefix, toChecklist, applyChecklist,
  parseLanguage, normalizeGroup, normalizeRules, mergeLanguage, emptyGroups
};
