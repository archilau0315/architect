const db = require('../db');
const { toJsonText, parseJson, clampInt, normalizeText, normalizeOptionalText } = require('./videoWorkbenchUtils');

/**
 * 视频创作项目服务（P1-B）
 * 所有读写都带 user_id 条件，保证用户之间数据隔离。
 */

const PROJECT_FIELDS = `id, user_id, name, outline, style, spec_json, status, created_at, updated_at`;

const serialize = (row) => {
  if (!row) return null;
  return {
    projectId: Number(row.id),
    userId: row.user_id,
    name: row.name,
    outline: row.outline || '',
    style: row.style || '',
    spec: parseJson(row.spec_json),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

async function createProject({ userId, name, outline = null, style = null, spec = null }) {
  const safeName = normalizeText(name, 200);
  if (!safeName) return { error: 'NAME_REQUIRED' };

  const [result] = await db.query(
    `INSERT INTO kbit_video_projects (user_id, name, outline, style, spec_json)
     VALUES (?, ?, ?, ?, ?)`,
    [String(userId), safeName, normalizeOptionalText(outline, 4000), normalizeOptionalText(style, 200), toJsonText(spec)]
  );
  const project = await getProject(result.insertId, userId);
  return { project };
}

async function getProject(projectId, userId) {
  const id = clampInt(projectId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;
  const [rows] = await db.query(
    `SELECT ${PROJECT_FIELDS} FROM kbit_video_projects WHERE id = ? AND user_id = ? LIMIT 1`,
    [id, String(userId)]
  );
  return serialize(rows[0]);
}

async function listProjects(userId, { limit = 20, offset = 0, status = null } = {}) {
  if (userId == null || userId === '') return [];
  const safeLimit = clampInt(limit, 1, 100, 20);
  const safeOffset = clampInt(offset, 0, Number.MAX_SAFE_INTEGER, 0);
  const params = [String(userId)];
  let sql = `SELECT ${PROJECT_FIELDS} FROM kbit_video_projects WHERE user_id = ? AND status <> 'archived'`;
  if (status) {
    sql = `SELECT ${PROJECT_FIELDS} FROM kbit_video_projects WHERE user_id = ? AND status = ?`;
    params.push(status);
  }
  sql += ' ORDER BY updated_at DESC LIMIT ? OFFSET ?';
  params.push(safeLimit, safeOffset);
  const [rows] = await db.query(sql, params);
  return rows.map(serialize);
}

async function updateProject(projectId, userId, patch = {}) {
  const id = clampInt(projectId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;

  const sets = [];
  const params = [];
  const push = (column, value) => {
    if (value === undefined) return;
    sets.push(`${column} = ?`);
    params.push(value);
  };

  if (patch.name !== undefined) {
    const safeName = normalizeText(patch.name, 200);
    if (!safeName) return { error: 'NAME_REQUIRED' };
    push('name', safeName);
  }
  if (patch.outline !== undefined) push('outline', normalizeOptionalText(patch.outline, 4000));
  if (patch.style !== undefined) push('style', normalizeOptionalText(patch.style, 200));
  if (patch.spec !== undefined) push('spec_json', toJsonText(patch.spec));
  if (patch.status === 'active' || patch.status === 'archived') push('status', patch.status);

  if (sets.length === 0) return { project: await getProject(id, userId) };

  params.push(id, String(userId));
  await db.query(
    `UPDATE kbit_video_projects SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  return { project: await getProject(id, userId) };
}

async function archiveProject(projectId, userId) {
  const id = clampInt(projectId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return false;
  const [result] = await db.query(
    `UPDATE kbit_video_projects SET status = 'archived' WHERE id = ? AND user_id = ?`,
    [id, String(userId)]
  );
  return result.affectedRows > 0;
}

/** 校验项目归属，供分镜服务复用 */
async function assertProjectOwner(projectId, userId) {
  const id = clampInt(projectId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;
  const [rows] = await db.query(
    'SELECT id FROM kbit_video_projects WHERE id = ? AND user_id = ? LIMIT 1',
    [id, String(userId)]
  );
  return rows[0] ? id : null;
}

module.exports = {
  serialize,
  createProject,
  getProject,
  listProjects,
  updateProject,
  archiveProject,
  assertProjectOwner
};
