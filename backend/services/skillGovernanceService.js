/**
 * C-03 技能版本与 G4 审批
 * - 版本内容保存完整技能快照（kbit_skill_versions.content_json）
 * - 发布/回滚必须经 G4 审核，审核通过后才更新现用技能（kbit_knowledge_skills）
 */
const db = require('../db');

const VERSION_TYPE = { style: 'style', checklist: 'rule', template: 'process', fact: 'text' };

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}
function skillType(kind) {
  return VERSION_TYPE[kind] || 'method';
}
function skillFromRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    kind: row.kind,
    content: row.content,
    triggerKind: row.trigger_kind || null,
    roleKey: row.role_key || null,
    rules: parseJson(row.rules_json, []),
    procedure: parseJson(row.procedure_json, []),
    tools: parseJson(row.tools_json, []),
    examples: parseJson(row.examples_json, []),
    sourceRefs: parseJson(row.source_refs, []),
    projectId: row.project_id ? Number(row.project_id) : null,
    status: row.status || 'draft',
    version: Number(row.version) || 1
  };
}
function snapshotOf(skill) {
  return {
    name: skill.name,
    kind: skill.kind,
    content: skill.content,
    triggerKind: skill.triggerKind || null,
    roleKey: skill.roleKey || null,
    rules: Array.isArray(skill.rules) ? skill.rules : [],
    procedure: Array.isArray(skill.procedure) ? skill.procedure : [],
    tools: Array.isArray(skill.tools) ? skill.tools : [],
    examples: Array.isArray(skill.examples) ? skill.examples : [],
    sourceRefs: Array.isArray(skill.sourceRefs) ? skill.sourceRefs : []
  };
}
function mapVersion(row) {
  return {
    id: Number(row.id),
    skillId: Number(row.skill_id),
    version: Number(row.version),
    skillType: row.skill_type,
    content: parseJson(row.content_json, {}),
    sourceRefs: parseJson(row.source_refs_json, []),
    scope: parseJson(row.scope_json, {}),
    status: row.status,
    reviewId: row.review_id ? Number(row.review_id) : null,
    createdAt: row.created_at,
    publishedAt: row.published_at || null
  };
}
async function loadSkill(userId, skillId) {
  const [rows] = await db.query('SELECT * FROM kbit_knowledge_skills WHERE id = ? AND user_id = ? LIMIT 1', [skillId, userId]);
  if (!rows[0]) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
  return skillFromRow(rows[0]);
}
async function audit(userId, action, targetId, summary, detail = {}) {
  try {
    await db.query(
      'INSERT INTO kbit_audit_logs (user_id, project_id, actor_type, actor_id, action, target_type, target_id, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, null, 'user', userId, action, 'skill', String(targetId), String(summary || '').slice(0, 500), JSON.stringify(detail || {})]
    );
  } catch { /* 审计失败不阻断 */ }
}

async function recordInitialVersion(userId, skillId) {
  const skill = await loadSkill(userId, skillId);
  const [existing] = await db.query('SELECT id FROM kbit_skill_versions WHERE user_id = ? AND skill_id = ? AND version = ? LIMIT 1', [userId, skillId, skill.version]);
  if (existing[0]) return existing[0].id;
  const status = ['draft', 'published', 'archived'].includes(skill.status) ? skill.status : 'draft';
  const [result] = await db.query(
    `INSERT INTO kbit_skill_versions (user_id, skill_id, version, skill_type, content_json, source_refs_json, scope_json, status, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${status === 'published' ? 'NOW()' : 'NULL'})`,
    [userId, skillId, skill.version, skillType(skill.kind), JSON.stringify(snapshotOf(skill)), JSON.stringify(skill.sourceRefs), JSON.stringify({ projectId: skill.projectId, triggerKind: skill.triggerKind, roleKey: skill.roleKey }), status]
  );
  return Number(result.insertId);
}

async function listVersions(userId, skillId) {
  await loadSkill(userId, skillId);
  const [rows] = await db.query('SELECT * FROM kbit_skill_versions WHERE user_id = ? AND skill_id = ? ORDER BY version DESC LIMIT 100', [userId, skillId]);
  return rows.map(mapVersion);
}

async function createDraftVersion(userId, skillId, patch = {}) {
  const skill = await loadSkill(userId, skillId);
  const [rows] = await db.query('SELECT MAX(version) AS v FROM kbit_skill_versions WHERE user_id = ? AND skill_id = ?', [userId, skillId]);
  const next = Math.max(Number(skill.version) || 1, Number(rows[0]?.v) || 0) + 1;
  const merged = { ...skill };
  for (const key of ['name', 'kind', 'content', 'triggerKind', 'roleKey']) {
    if (patch[key] !== undefined) merged[key] = patch[key];
  }
  if (typeof patch.name === 'string' && !patch.name.trim()) throw bad('NAME_REQUIRED', '技能名称不能为空');
  if (typeof patch.content === 'string' && !patch.content.trim()) throw bad('CONTENT_REQUIRED', '技能内容不能为空');
  for (const key of ['rules', 'procedure', 'tools', 'examples', 'sourceRefs']) {
    if (Array.isArray(patch[key])) merged[key] = patch[key];
  }
  const [result] = await db.query(
    `INSERT INTO kbit_skill_versions (user_id, skill_id, version, skill_type, content_json, source_refs_json, scope_json, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [userId, skillId, next, skillType(merged.kind), JSON.stringify(snapshotOf(merged)), JSON.stringify(merged.sourceRefs), JSON.stringify({ projectId: skill.projectId, triggerKind: merged.triggerKind, roleKey: merged.roleKey })]
  );
  const [fresh] = await db.query('SELECT * FROM kbit_skill_versions WHERE id = ? LIMIT 1', [result.insertId]);
  return mapVersion(fresh[0]);
}

async function approveVersion(userId, versionId, { comment = '', action = 'skill_version.approved' } = {}) {
  const [rows] = await db.query('SELECT * FROM kbit_skill_versions WHERE id = ? AND user_id = ? LIMIT 1', [versionId, userId]);
  if (!rows[0]) throw bad('SKILL_VERSION_NOT_FOUND', '技能版本不存在或无权访问');
  const version = mapVersion(rows[0]);
  const skill = await loadSkill(userId, version.skillId);
  const content = version.content || {};
  const [reviewResult] = await db.query(
    `INSERT INTO kbit_reviews (user_id, project_id, gate, target_type, target_id, target_version, status, comment, reviewer, decided_at)
     VALUES (?, ?, 'g4', 'skill_version', ?, ?, 'approved', ?, ?, NOW())`,
    [userId, skill.projectId, versionId, version.version, String(comment || '').slice(0, 1000), userId]
  );
  const reviewId = reviewResult.insertId;

  await db.query("UPDATE kbit_skill_versions SET status = 'archived' WHERE user_id = ? AND skill_id = ? AND id <> ?", [userId, skill.id, versionId]);
  await db.query("UPDATE kbit_skill_versions SET status = 'published', review_id = ?, published_at = NOW() WHERE id = ?", [reviewId, versionId]);
  await db.query(
    `UPDATE kbit_knowledge_skills SET
       name = ?, kind = ?, content = ?, trigger_kind = ?, role_key = ?,
       rules_json = ?, procedure_json = ?, tools_json = ?, examples_json = ?, source_refs = ?,
       status = 'published', enabled = 1, version = ?
     WHERE id = ? AND user_id = ?`,
    [
      content.name || skill.name, content.kind || skill.kind, content.content || skill.content,
      content.triggerKind ?? null, content.roleKey ?? null,
      JSON.stringify(Array.isArray(content.rules) ? content.rules : []),
      JSON.stringify(Array.isArray(content.procedure) ? content.procedure : []),
      JSON.stringify(Array.isArray(content.tools) ? content.tools : []),
      JSON.stringify(Array.isArray(content.examples) ? content.examples : []),
      JSON.stringify(Array.isArray(content.sourceRefs) ? content.sourceRefs : []),
      version.version, skill.id, userId
    ]
  );
  await audit(userId, action, versionId, `技能「${content.name || skill.name}」发布 v${version.version}（G4 审核通过）`, { skillId: skill.id, version: version.version, reviewId });
  return { versionId, skillId: skill.id, version: version.version, reviewId, status: 'published' };
}

async function rollbackVersion(userId, versionId, comment = '') {
  return approveVersion(userId, versionId, { comment, action: 'skill_version.rollback' });
}

module.exports = { recordInitialVersion, listVersions, createDraftVersion, approveVersion, rollbackVersion, skillType, snapshotOf };
