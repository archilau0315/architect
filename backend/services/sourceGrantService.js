/**
 * C-01 只读目录授权
 * - 每个授权绑定 user + project + root_path（必须通过路径策略且为目录）
 * - 支持排除项 excludes（相对路径前缀/文件名）
 * - 撤销后检索/读取过滤由 knowledgeService 根据 grant.status 生效；审计保留
 */
const db = require('../db');
const { assertAllowed } = require('./pathPolicy');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function mapGrant(row) {
  return {
    id: Number(row.id),
    projectId: Number(row.project_id),
    rootPath: row.root_path,
    excludes: parseJson(row.excludes_json, []),
    status: row.status,
    createdAt: row.created_at,
    revokedAt: row.revoked_at || null
  };
}

async function audit(userId, projectId, action, targetId, summary, detail = {}) {
  try {
    await db.query(
      'INSERT INTO kbit_audit_logs (user_id, project_id, actor_type, actor_id, action, target_type, target_id, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, projectId, 'user', userId, action, 'source_grant', String(targetId), String(summary || '').slice(0, 500), JSON.stringify(detail || {})]
    );
  } catch { /* 审计失败不阻断 */ }
}

async function loadProject(userId, projectId) {
  const [rows] = await db.query('SELECT id, root_path FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
  if (!rows[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  return rows[0];
}

async function createGrant(userId, projectId, { rootPath = null, excludes = [] } = {}) {
  const project = await loadProject(userId, projectId);
  const target = String(rootPath || project.root_path || '').trim();
  if (!target) throw bad('VALIDATION_FAILED', '缺少要授权的目录路径');
  const resolved = assertAllowed(target);
  const cleanExcludes = (Array.isArray(excludes) ? excludes : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, 50);
  const [existing] = await db.query(
    "SELECT * FROM kbit_source_grants WHERE user_id = ? AND project_id = ? AND root_path = ? AND status = 'active' LIMIT 1",
    [userId, projectId, resolved]
  );
  if (existing[0]) {
    if (cleanExcludes.length > 0) {
      await db.query('UPDATE kbit_source_grants SET excludes_json = ? WHERE id = ?', [JSON.stringify(cleanExcludes), existing[0].id]);
      existing[0].excludes_json = JSON.stringify(cleanExcludes);
    }
    return mapGrant(existing[0]);
  }
  const [result] = await db.query(
    "INSERT INTO kbit_source_grants (user_id, project_id, root_path, excludes_json, status) VALUES (?, ?, ?, ?, 'active')",
    [userId, projectId, resolved, JSON.stringify(cleanExcludes)]
  );
  await audit(userId, projectId, 'source_grant.created', result.insertId, `授权只读目录：${resolved}`, { rootPath: resolved, excludes: cleanExcludes });
  const [rows] = await db.query('SELECT * FROM kbit_source_grants WHERE id = ? LIMIT 1', [result.insertId]);
  return mapGrant(rows[0]);
}

async function listGrants(userId, projectId) {
  await loadProject(userId, projectId);
  const [rows] = await db.query('SELECT * FROM kbit_source_grants WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 100', [userId, projectId]);
  return rows.map(mapGrant);
}

async function revokeGrant(userId, grantId) {
  const [rows] = await db.query('SELECT * FROM kbit_source_grants WHERE id = ? AND user_id = ? LIMIT 1', [grantId, userId]);
  if (!rows[0]) throw bad('NOT_FOUND', '授权不存在或无权访问');
  if (rows[0].status === 'active') {
    await db.query("UPDATE kbit_source_grants SET status = 'revoked', revoked_at = NOW() WHERE id = ?", [grantId]);
    await audit(userId, rows[0].project_id, 'source_grant.revoked', grantId, `撤销目录授权：${rows[0].root_path}`, { rootPath: rows[0].root_path });
  }
  const [fresh] = await db.query('SELECT * FROM kbit_source_grants WHERE id = ? LIMIT 1', [grantId]);
  return mapGrant(fresh[0]);
}

async function requireActiveGrant(userId, projectId, rootPath) {
  if (!projectId) throw bad('SOURCE_GRANT_REQUIRED', '缺少项目上下文，无法导入目录（需先授权只读目录）', { projectId: null });
  const resolved = String(rootPath || '').trim();
  const [rows] = await db.query(
    "SELECT * FROM kbit_source_grants WHERE user_id = ? AND project_id = ? AND root_path = ? AND status = 'active' LIMIT 1",
    [userId, projectId, resolved]
  );
  if (!rows[0]) {
    throw bad('SOURCE_GRANT_REQUIRED', '该目录尚未授权只读访问，请先在项目页创建目录授权（C-01）', { projectId: Number(projectId), rootPath: resolved });
  }
  return mapGrant(rows[0]);
}

module.exports = { createGrant, listGrants, revokeGrant, requireActiveGrant, mapGrant };
