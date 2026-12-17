/**
 * 技能服务：结构化技能、任务匹配、规则校验、使用记录
 * 技能 = 名称 + 内容 + 绑定（trigger_kind/role_key）+ rules + 状态/版本/统计
 */
const db = require('../db');
const flags = require('./featureFlags');
const governance = require('./skillGovernanceService');

const KINDS = ['style', 'checklist', 'template', 'fact'];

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

function parseSkill(row) {
  return {
    id: Number(row.id),
    name: row.name,
    kind: row.kind,
    content: row.content,
    enabled: row.enabled !== 0,
    projectId: row.project_id ? Number(row.project_id) : null,
    triggerKind: row.trigger_kind || null,
    roleKey: row.role_key || null,
    rules: parseJson(row.rules_json, []),
    procedure: parseJson(row.procedure_json, []),
    tools: parseJson(row.tools_json, []),
    examples: parseJson(row.examples_json, []),
    sourceRefs: parseJson(row.source_refs, []),
    status: row.status || 'published',
    version: Number(row.version) || 1,
    usageCount: Number(row.usage_count) || 0,
    passCount: Number(row.pass_count) || 0,
    updatedAt: row.updated_at
  };
}

async function listSkills(userId) {
  const [rows] = await db.query(
    'SELECT * FROM kbit_knowledge_skills WHERE user_id = ? ORDER BY updated_at DESC',
    [userId]
  );
  return rows.map(parseSkill);
}

async function ensureDefaults(userId) {
  const [rows] = await db.query('SELECT COUNT(*) AS n FROM kbit_knowledge_skills WHERE user_id = ?', [userId]);
  if (Number(rows[0].n) > 0) return;

  const defaults = [
    {
      name: '面积分配校核',
      kind: 'checklist',
      content: '面积表必须给出合计与核对说明，所有面积标注为建议值，且合计等于任务书总建筑面积。',
      triggerKind: 'program',
      roleKey: 'layout',
      rules: [
        { type: 'contains', value: '### 核对', message: '缺少核对说明' },
        { type: 'regex', value: '建议值', message: '缺少建议值标注' }
      ]
    },
    {
      name: '总图退界校核',
      kind: 'checklist',
      content: '总图方案必须写明退界建议值，并给出与用地尺寸的校核（≤）。',
      triggerKind: 'site',
      roleKey: 'strategist',
      rules: [
        { type: 'contains', value: '退界', message: '缺少退界说明' },
        { type: 'regex', value: '≤', message: '缺少尺寸校核' }
      ]
    },
    {
      name: '汇报版式规范',
      kind: 'style',
      content: '提案大纲按 P1–P12 编号，每页一个主题；包含设计任务、场地、平面、材料与待确认事项。',
      triggerKind: 'outline',
      roleKey: 'layout',
      rules: [
        { type: 'regex', value: 'P1', message: '缺少页序编号' },
        { type: 'contains', value: '待确认', message: '缺少待确认事项' }
      ]
    }
  ];

  for (const skill of defaults) {
    await db.query(
      'INSERT INTO kbit_knowledge_skills (user_id, name, kind, content, enabled, trigger_kind, role_key, rules_json, status) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)',
      [userId, skill.name, skill.kind, skill.content, skill.triggerKind, skill.roleKey, JSON.stringify(skill.rules), 'published']
    );
  }
}

async function createSkill(userId, payload = {}) {
  const title = String(payload.name || '').trim().slice(0, 200);
  const body = String(payload.content || '').trim();
  if (!title) throw bad('NAME_REQUIRED', '请先填写技能名称');
  if (!body) throw bad('CONTENT_REQUIRED', '请先填写技能内容');
  const safeKind = KINDS.includes(payload.kind) ? payload.kind : 'style';
  const status = flags.isEnabled('SKILL_GOVERNANCE')
    ? 'draft'
    : (['draft', 'published', 'archived'].includes(payload.status) ? payload.status : 'published');

  const [result] = await db.query(
    `INSERT INTO kbit_knowledge_skills
      (user_id, name, kind, content, enabled, trigger_kind, role_key, rules_json, procedure_json, tools_json, examples_json, source_refs, status)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId, title, safeKind, body.slice(0, 20000),
      payload.triggerKind || null,
      payload.roleKey || null,
      JSON.stringify(Array.isArray(payload.rules) ? payload.rules : []),
      JSON.stringify(Array.isArray(payload.procedure) ? payload.procedure : []),
      JSON.stringify(Array.isArray(payload.tools) ? payload.tools : []),
      JSON.stringify(Array.isArray(payload.examples) ? payload.examples : []),
      JSON.stringify(Array.isArray(payload.sourceRefs) ? payload.sourceRefs : []),
      status
    ]
  );
  const skillId = Number(result.insertId);
  if (flags.isEnabled('SKILL_GOVERNANCE')) await governance.recordInitialVersion(userId, skillId);
  return { id: skillId };
}

async function updateSkill(userId, skillId, patch = {}) {
  if (flags.isEnabled('SKILL_GOVERNANCE')) {
    const disallowed = Object.keys(patch).filter((key) => patch[key] !== undefined && key !== 'enabled');
    if (disallowed.length > 0) {
      throw bad('SKILL_VERSION_REQUIRED', '技能内容修改需先创建新版本并完成 G4 审核');
    }
  }
  const fields = [];
  const params = [];
  if (typeof patch.enabled === 'boolean') {
    fields.push('enabled = ?');
    params.push(patch.enabled ? 1 : 0);
  }
  if (typeof patch.name === 'string' && patch.name.trim()) {
    fields.push('name = ?');
    params.push(patch.name.trim().slice(0, 200));
  }
  if (typeof patch.content === 'string' && patch.content.trim()) {
    fields.push('content = ?');
    params.push(patch.content.trim().slice(0, 20000));
  }
  if (typeof patch.kind === 'string' && KINDS.includes(patch.kind)) {
    fields.push('kind = ?');
    params.push(patch.kind);
  }
  if (patch.triggerKind !== undefined) {
    fields.push('trigger_kind = ?');
    params.push(patch.triggerKind || null);
  }
  if (patch.roleKey !== undefined) {
    fields.push('role_key = ?');
    params.push(patch.roleKey || null);
  }
  if (Array.isArray(patch.rules)) {
    fields.push('rules_json = ?');
    params.push(JSON.stringify(patch.rules));
  }
  if (Array.isArray(patch.procedure)) {
    fields.push('procedure_json = ?');
    params.push(JSON.stringify(patch.procedure));
  }
  if (Array.isArray(patch.tools)) {
    fields.push('tools_json = ?');
    params.push(JSON.stringify(patch.tools));
  }
  if (Array.isArray(patch.examples)) {
    fields.push('examples_json = ?');
    params.push(JSON.stringify(patch.examples));
  }
  if (Array.isArray(patch.sourceRefs)) {
    fields.push('source_refs = ?');
    params.push(JSON.stringify(patch.sourceRefs));
  }
  if (['draft', 'published', 'archived'].includes(patch.status)) {
    fields.push('status = ?');
    params.push(patch.status);
  }
  if (fields.length === 0) throw bad('NOTHING_TO_UPDATE', '没有可更新的字段');
  if (!flags.isEnabled('SKILL_GOVERNANCE')) fields.push('version = version + 1');

  params.push(skillId, userId);
  const [result] = await db.query(
    `UPDATE kbit_knowledge_skills SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  if (result.affectedRows === 0) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
}

async function deleteSkill(userId, skillId) {
  const [result] = await db.query(
    'DELETE FROM kbit_knowledge_skills WHERE id = ? AND user_id = ?',
    [skillId, userId]
  );
  if (result.affectedRows === 0) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
}

async function listSkillsForTask(userId, { kind = null, roleKey = null } = {}) {
  await ensureDefaults(userId);
  const skills = await listSkills(userId);
  return skills.filter((skill) => {
    if (!skill.enabled || skill.status !== 'published') return false;
    if (skill.triggerKind && skill.triggerKind !== kind) return false;
    if (skill.roleKey && roleKey && skill.roleKey !== roleKey) return false;
    return true;
  });
}

function validateRules(rules, text) {
  const content = String(text || '');
  const results = [];
  for (const rule of Array.isArray(rules) ? rules : []) {
    const type = rule?.type;
    const value = rule?.value;
    let ok = true;
    if (type === 'contains') ok = content.includes(String(value));
    else if (type === 'notContains') ok = !content.includes(String(value));
    else if (type === 'regex') {
      try {
        ok = new RegExp(String(value), 'm').test(content);
      } catch {
        ok = true;
      }
    } else if (type === 'min') ok = content.length >= Number(value);
    results.push({ ok, message: rule?.message || `${type}:${value}` });
  }
  return results;
}

async function recordRun(userId, skillId, kind, pass, detail) {
  try {
    await db.query(
      'INSERT INTO kbit_skill_runs (user_id, skill_id, task_kind, result, detail) VALUES (?, ?, ?, ?, ?)',
      [userId, skillId, kind || null, pass ? 'pass' : 'fail', String(detail || '').slice(0, 500)]
    );
    await db.query(
      'UPDATE kbit_knowledge_skills SET usage_count = usage_count + 1, pass_count = pass_count + ? WHERE id = ?',
      [pass ? 1 : 0, skillId]
    );
  } catch {
    /* 统计失败不影响任务 */
  }
}

async function applySkills(userId, { kind, roleKey, text }) {
  const skills = await listSkillsForTask(userId, { kind, roleKey });
  if (skills.length === 0) return { text, results: [] };

  const results = [];
  for (const skill of skills) {
    const checks = validateRules(skill.rules, text);
    const failed = checks.filter((check) => !check.ok);
    const pass = failed.length === 0;
    await recordRun(userId, skill.id, kind, pass, failed.map((f) => f.message).join('; '));
    results.push({ id: skill.id, name: skill.name, pass, failed });
  }

  const lines = ['', '### 技能校验', ''];
  results.forEach((result) => {
    lines.push(`- ${result.name}：${result.pass ? '通过' : `未通过（${result.failed.map((f) => f.message).join('；')}）`}`);
  });
  return { text: `${text}\n${lines.join('\n')}`, results };
}

module.exports = {
  listSkills, createSkill, updateSkill, deleteSkill,
  listSkillsForTask, applySkills, validateRules, ensureDefaults, recordRun
};
