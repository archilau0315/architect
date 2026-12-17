/**
 * C-03 技能版本与 G4 审批
 * - 版本内容保存完整技能快照（kbit_skill_versions.content_json）
 * - 发布/回滚必须经 G4 审核，审核通过后才更新现用技能（kbit_knowledge_skills）
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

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
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const [rows] = await db.query('SELECT * FROM kbit_knowledge_skills WHERE id = ? LIMIT 1', [skillId]);
    if (!rows[0]) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!role) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
    } else if (String(rows[0].user_id) !== String(userId)) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
  } else {
    await loadSkill(userId, skillId);
  }
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_skill_versions WHERE skill_id = ? ORDER BY version DESC LIMIT 100', [skillId])
    : await db.query('SELECT * FROM kbit_skill_versions WHERE user_id = ? AND skill_id = ? ORDER BY version DESC LIMIT 100', [userId, skillId]);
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
  const [rows] = await db.query('SELECT * FROM kbit_skill_versions WHERE id = ? LIMIT 1', [versionId]);
  if (!rows[0]) throw bad('SKILL_VERSION_NOT_FOUND', '技能版本不存在或无权访问');
  const version = mapVersion(rows[0]);
  const [skillRows] = await db.query('SELECT * FROM kbit_knowledge_skills WHERE id = ? LIMIT 1', [version.skillId]);
  if (!skillRows[0]) throw bad('SKILL_NOT_FOUND', '技能不存在');
  const skill = skillFromRow(skillRows[0]);
  const ownerId = String(skillRows[0].user_id);
  if (flags.isEnabled('RBAC')) {
    const role = skill.projectId ? await rbac.getRole(userId, skill.projectId) : null;
    if (!['owner', 'reviewer'].includes(role)) throw bad('SKILL_REVIEW_FORBIDDEN', '只有项目 owner 或 reviewer 可以审批技能版本');
    if (ownerId === String(userId)) throw bad('SELF_REVIEW_FORBIDDEN', '技能 owner 不能审批自己的版本');
  } else if (ownerId !== String(userId)) {
    throw bad('SKILL_VERSION_NOT_FOUND', '技能版本不存在或无权访问');
  }
  const content = version.content || {};
  const [reviewResult] = await db.query(
    `INSERT INTO kbit_reviews (user_id, project_id, gate, target_type, target_id, target_version, status, comment, reviewer, decided_at)
     VALUES (?, ?, 'g4', 'skill_version', ?, ?, 'approved', ?, ?, NOW())`,
    [userId, skill.projectId, versionId, version.version, String(comment || '').slice(0, 1000), userId]
  );
  const reviewId = reviewResult.insertId;

  await db.query("UPDATE kbit_skill_versions SET status = 'archived' WHERE user_id = ? AND skill_id = ? AND id <> ?", [ownerId, skill.id, versionId]);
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
      version.version, skill.id, ownerId
    ]
  );
  await audit(userId, action, versionId, `技能「${content.name || skill.name}」发布 v${version.version}（G4 审核通过）`, { skillId: skill.id, version: version.version, reviewId });
  return { versionId, skillId: skill.id, version: version.version, reviewId, status: 'published' };
}

async function rollbackVersion(userId, versionId, comment = '') {
  return approveVersion(userId, versionId, { comment, action: 'skill_version.rollback' });
}

function mapCandidate(row) {
  return {
    id: Number(row.id),
    projectId: row.project_id ? Number(row.project_id) : null,
    name: row.name,
    skillType: row.skill_type,
    content: parseJson(row.content_json, {}),
    sourceRefs: parseJson(row.source_refs_json, []),
    scope: parseJson(row.scope_json, {}),
    status: row.status,
    createdAt: row.created_at,
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null
  };
}

async function createCandidate(userId, payload = {}) {
  const name = String(payload.name || '').trim().slice(0, 200);
  const body = String(payload.content || '').trim();
  if (!name) throw bad('NAME_REQUIRED', '候选技能名称不能为空');
  if (!body) throw bad('CONTENT_REQUIRED', '候选技能内容不能为空');
  const kind = ['style', 'checklist', 'template', 'fact'].includes(payload.kind) ? payload.kind : 'style';
  const content = {
    name,
    kind,
    content: body.slice(0, 20000),
    triggerKind: payload.triggerKind || null,
    roleKey: payload.roleKey || null,
    rules: Array.isArray(payload.rules) ? payload.rules : [],
    procedure: Array.isArray(payload.procedure) ? payload.procedure : [],
    tools: Array.isArray(payload.tools) ? payload.tools : [],
    examples: Array.isArray(payload.examples) ? payload.examples : []
  };
  const sourceRefs = Array.isArray(payload.sourceRefs) ? payload.sourceRefs : [];
  const [result] = await db.query(
    `INSERT INTO kbit_skill_candidates (user_id, project_id, name, skill_type, content_json, source_refs_json, scope_json, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [userId, payload.projectId || null, name, skillType(kind), JSON.stringify(content), JSON.stringify(sourceRefs), JSON.stringify({ projectId: payload.projectId || null, triggerKind: content.triggerKind, roleKey: content.roleKey })]
  );
  const [rows] = await db.query('SELECT * FROM kbit_skill_candidates WHERE id = ? LIMIT 1', [result.insertId]);
  await audit(userId, 'skill_candidate.created', result.insertId, `创建技能候选：${name}`, { projectId: payload.projectId || null });
  return mapCandidate(rows[0]);
}

async function listCandidates(userId, status = null) {
  const useRbac = flags.isEnabled('RBAC');
  const params = useRbac ? [userId, userId] : [userId];
  let sql = useRbac
    ? 'SELECT * FROM kbit_skill_candidates WHERE (user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = kbit_skill_candidates.project_id AND m.user_id = ?))'
    : 'SELECT * FROM kbit_skill_candidates WHERE user_id = ?';
  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  sql += ' ORDER BY id DESC LIMIT 100';
  const [rows] = await db.query(sql, params);
  return rows.map(mapCandidate);
}

async function loadCandidate(userId, candidateId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_skill_candidates WHERE id = ? LIMIT 1', [candidateId])
    : await db.query('SELECT * FROM kbit_skill_candidates WHERE id = ? AND user_id = ? LIMIT 1', [candidateId, userId]);
  if (!rows[0]) throw bad('SKILL_CANDIDATE_NOT_FOUND', '技能候选不存在或无权访问');
  if (useRbac) {
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!role) throw bad('SKILL_CANDIDATE_NOT_FOUND', '技能候选不存在或无权访问');
    } else if (String(rows[0].user_id) !== String(userId)) throw bad('SKILL_CANDIDATE_NOT_FOUND', '技能候选不存在或无权访问');
  }
  return rows[0];
}

async function submitCandidate(userId, candidateId) {
  const useRbac = flags.isEnabled('RBAC');
  const row = await loadCandidate(userId, candidateId);
  if (useRbac && row.project_id) {
    const role = await rbac.getRole(userId, Number(row.project_id));
    if (!['owner', 'editor'].includes(role) && String(row.user_id) !== String(userId)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 或候选创建人可以提交候选');
  }
  const [result] = useRbac
    ? await db.query("UPDATE kbit_skill_candidates SET status = 'in_review' WHERE id = ? AND status = 'draft'", [candidateId])
    : await db.query("UPDATE kbit_skill_candidates SET status = 'in_review' WHERE id = ? AND user_id = ? AND status = 'draft'", [candidateId, userId]);
  if (result.affectedRows === 0) throw bad('CANDIDATE_STATE_INVALID', '只有草稿候选可以提交审核');
  const [rows] = await db.query('SELECT * FROM kbit_skill_candidates WHERE id = ? LIMIT 1', [candidateId]);
  await audit(userId, 'skill_candidate.submitted', candidateId, `提交技能候选审核：${rows[0].name}`, {});
  return mapCandidate(rows[0]);
}

async function reviewCandidate(userId, candidateId, { decision = 'approve', comment = '' } = {}) {
  const useRbac = flags.isEnabled('RBAC');
  const row = await loadCandidate(userId, candidateId);
  if (useRbac) {
    if (!row.project_id) {
      if (String(row.user_id) !== String(userId)) throw bad('SKILL_CANDIDATE_NOT_FOUND', '技能候选不存在或无权访问');
    } else {
      const role = await rbac.getRole(userId, Number(row.project_id));
      if (!['owner', 'reviewer'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner 或 reviewer 可以审核技能候选');
      if (String(row.user_id) === String(userId)) throw bad('SELF_REVIEW_FORBIDDEN', '候选创建人不能审核自己的候选');
    }
  }
  if (!['draft', 'in_review'].includes(row.status)) throw bad('CANDIDATE_STATE_INVALID', '当前候选状态不可审核');
  if (decision === 'reject') {
    await db.query(
      useRbac
        ? "UPDATE kbit_skill_candidates SET status = 'rejected', reviewed_by = ?, reviewed_at = NOW() WHERE id = ?"
        : "UPDATE kbit_skill_candidates SET status = 'rejected', reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND user_id = ?",
      useRbac ? [userId, candidateId] : [userId, candidateId, userId]
    );
    await audit(userId, 'skill_candidate.rejected', candidateId, `拒绝技能候选：${row.name}`, { comment: String(comment || '').slice(0, 500) });
    const [fresh] = await db.query('SELECT * FROM kbit_skill_candidates WHERE id = ? LIMIT 1', [candidateId]);
    return { candidate: mapCandidate(fresh[0]), skillId: null };
  }
  if (decision !== 'approve') throw bad('VALIDATION_FAILED', '未知的审核结论');
  if (!require('./featureFlags').isEnabled('SKILL_GOVERNANCE')) {
    throw bad('SKILL_GOVERNANCE_REQUIRED', '技能候选转正式技能需先开启 STUDIO_V2_SKILL_GOVERNANCE');
  }
  const content = parseJson(row.content_json, {});
  const skillService = require('./skillService');
  const created = await skillService.createSkill(row.user_id || userId, {
    projectId: row.project_id || null,
    name: String(content.name || row.name || '').slice(0, 200),
    kind: content.kind,
    content: content.content,
    triggerKind: content.triggerKind,
    roleKey: content.roleKey,
    rules: content.rules,
    procedure: content.procedure,
    tools: content.tools,
    examples: content.examples,
    sourceRefs: parseJson(row.source_refs_json, []),
    status: 'draft'
  });
  await db.query(
    useRbac
      ? "UPDATE kbit_skill_candidates SET status = 'published', reviewed_by = ?, reviewed_at = NOW() WHERE id = ?"
      : "UPDATE kbit_skill_candidates SET status = 'published', reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND user_id = ?",
    useRbac ? [userId, candidateId] : [userId, candidateId, userId]
  );
  await audit(userId, 'skill_candidate.approved', candidateId, `技能候选转为草稿技能：${row.name}`, { skillId: created.id, comment: String(comment || '').slice(0, 500) });
  const [fresh] = await db.query('SELECT * FROM kbit_skill_candidates WHERE id = ? LIMIT 1', [candidateId]);
  return { candidate: mapCandidate(fresh[0]), skillId: created.id };
}

async function listSkillMetrics(userId) {
  const [rows] = await db.query(
    `SELECT s.id, s.name, s.status, s.version, s.usage_count, s.pass_count, s.updated_at,
            COUNT(r.id) AS run_count, SUM(CASE WHEN r.result = 'pass' THEN 1 ELSE 0 END) AS pass_runs, MAX(r.created_at) AS last_run_at
       FROM kbit_knowledge_skills s
       LEFT JOIN kbit_skill_runs r ON r.skill_id = s.id
      WHERE s.user_id = ?
      GROUP BY s.id
      ORDER BY s.updated_at DESC
      LIMIT 200`,
    [userId]
  );
  return rows.map((row) => {
    const runCount = Number(row.run_count) || 0;
    const passRuns = Number(row.pass_runs) || 0;
    return {
      id: Number(row.id), name: row.name, status: row.status, version: Number(row.version) || 1,
      usageCount: Number(row.usage_count) || 0, passCount: Number(row.pass_count) || 0,
      runCount, passRuns, passRate: runCount > 0 ? Number((passRuns / runCount).toFixed(2)) : null,
      lastRunAt: row.last_run_at || null, updatedAt: row.updated_at
    };
  });
}

async function retireSkill(userId, skillId) {
  await loadSkill(userId, skillId);
  await db.query("UPDATE kbit_knowledge_skills SET status = 'archived', enabled = 0 WHERE id = ? AND user_id = ?", [skillId, userId]);
  await audit(userId, 'skill.retired', skillId, '技能退役（归档，保留历史版本与统计）', {});
  return { id: Number(skillId), status: 'archived', enabled: false };
}

async function restoreSkill(userId, skillId) {
  const skill = await loadSkill(userId, skillId);
  if (skill.status !== 'archived') throw bad('SKILL_STATE_INVALID', '只有已退役技能可以恢复');
  await db.query("UPDATE kbit_knowledge_skills SET status = 'published', enabled = 1 WHERE id = ? AND user_id = ?", [skillId, userId]);
  await audit(userId, 'skill.restored', skillId, '技能恢复启用', {});
  return { id: Number(skillId), status: 'published', enabled: true };
}

module.exports = { recordInitialVersion, listVersions, createDraftVersion, approveVersion, rollbackVersion, skillType, snapshotOf, createCandidate, listCandidates, submitCandidate, reviewCandidate, listSkillMetrics, retireSkill, restoreSkill };
