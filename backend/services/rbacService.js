/**
 * RBAC-01 项目成员与角色权限
 * 角色：owner / editor / reviewer / viewer
 * 本模块只提供成员与权限判断；各业务接口在 RBAC-02 接入
 */
const db = require('../db');

const ROLES = ['owner', 'editor', 'reviewer', 'viewer'];
const PERMISSIONS = {
  owner: ['view', 'edit', 'submit', 'review', 'manage_members', 'export', 'delete'],
  editor: ['view', 'edit', 'submit'],
  reviewer: ['view', 'review'],
  viewer: ['view']
};

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function can(role, action) {
  return (PERMISSIONS[role] || []).includes(action);
}
function mapMember(row) {
  return {
    id: Number(row.id),
    projectId: Number(row.project_id),
    userId: String(row.user_id),
    role: row.role,
    invitedBy: row.invited_by || null,
    createdAt: row.created_at,
    email: row.email || null,
    nickname: row.nickname || null
  };
}

async function loadProject(projectId) {
  const [rows] = await db.query('SELECT id, user_id FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId]);
  if (!rows[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  return rows[0];
}

async function ensureOwner(userId, projectId) {
  await db.query(
    "INSERT IGNORE INTO kbit_project_members (project_id, user_id, role, invited_by) VALUES (?, ?, 'owner', ?)",
    [projectId, String(userId), String(userId)]
  );
}

async function getRole(userId, projectId) {
  const [rows] = await db.query('SELECT role FROM kbit_project_members WHERE project_id = ? AND user_id = ? LIMIT 1', [projectId, String(userId)]);
  return rows[0]?.role || null;
}

async function requireProjectRole(userId, projectId, roles = []) {
  const role = await getRole(userId, projectId);
  if (!role) throw bad('RBAC_FORBIDDEN', '不是该项目成员');
  if (Array.isArray(roles) && roles.length > 0 && !roles.includes(role)) {
    throw bad('RBAC_FORBIDDEN', `当前角色（${role}）无权执行该操作`);
  }
  return role;
}

async function listMembers(userId, projectId) {
  await loadProject(projectId);
  await requireProjectRole(userId, projectId);
  const [rows] = await db.query(
    "SELECT * FROM kbit_project_members WHERE project_id = ? ORDER BY FIELD(role, 'owner','editor','reviewer','viewer'), id ASC",
    [projectId]
  );
  const numericIds = [...new Set(rows.map((row) => Number(row.user_id)).filter((id) => Number.isInteger(id) && id > 0))];
  let users = [];
  if (numericIds.length > 0) {
    [users] = await db.query('SELECT id, email, nickname FROM kbit_users WHERE id IN (?)', [numericIds]);
  }
  const userMap = new Map(users.map((u) => [String(u.id), u]));
  return rows.map((row) => mapMember({ ...row, email: userMap.get(String(row.user_id))?.email || null, nickname: userMap.get(String(row.user_id))?.nickname || null }));
}

async function resolveTargetUser({ email = null, userId = null }) {
  let rows = [];
  if (userId) {
    [rows] = await db.query('SELECT id, email, nickname FROM kbit_users WHERE id = ? LIMIT 1', [Number(userId)]);
  } else if (email) {
    [rows] = await db.query('SELECT id, email, nickname FROM kbit_users WHERE email = ? LIMIT 1', [String(email).trim()]);
  }
  if (!rows[0]) throw bad('USER_NOT_FOUND', '邀请的用户不存在（请先在主站注册）');
  return { userId: String(rows[0].id), email: rows[0].email, nickname: rows[0].nickname || null };
}

async function addMember(actorId, projectId, { email = null, userId = null, role = 'viewer' } = {}) {
  const project = await loadProject(projectId);
  await requireProjectRole(actorId, projectId, ['owner']);
  if (!ROLES.includes(role) || role === 'owner') throw bad('VALIDATION_FAILED', '邀请成员只能是 editor / reviewer / viewer');
  const target = await resolveTargetUser({ email, userId });
  if (target.userId === String(project.user_id)) throw bad('MEMBER_EXISTS', '项目所有者已是成员');
  const [existing] = await db.query('SELECT id, role FROM kbit_project_members WHERE project_id = ? AND user_id = ? LIMIT 1', [projectId, target.userId]);
  if (existing[0]) throw bad('MEMBER_EXISTS', '该用户已是项目成员');
  const [result] = await db.query(
    'INSERT INTO kbit_project_members (project_id, user_id, role, invited_by) VALUES (?, ?, ?, ?)',
    [projectId, target.userId, role, String(actorId)]
  );
  const [rows] = await db.query('SELECT * FROM kbit_project_members WHERE id = ? LIMIT 1', [result.insertId]);
  return { ...mapMember(rows[0]), email: target.email, nickname: target.nickname };
}

async function updateMemberRole(actorId, projectId, memberUserId, role) {
  await loadProject(projectId);
  await requireProjectRole(actorId, projectId, ['owner']);
  if (!ROLES.includes(role)) throw bad('VALIDATION_FAILED', '角色不合法');
  const [rows] = await db.query('SELECT * FROM kbit_project_members WHERE project_id = ? AND user_id = ? LIMIT 1', [projectId, String(memberUserId)]);
  if (!rows[0]) throw bad('MEMBER_NOT_FOUND', '成员不存在');
  if (rows[0].role === 'owner' && role !== 'owner') {
    const [owners] = await db.query("SELECT COUNT(*) AS n FROM kbit_project_members WHERE project_id = ? AND role = 'owner'", [projectId]);
    if (Number(owners[0].n) <= 1) throw bad('LAST_OWNER', '项目至少保留一个 owner');
  }
  await db.query('UPDATE kbit_project_members SET role = ? WHERE id = ?', [role, rows[0].id]);
  return { ...mapMember(rows[0]), role };
}

async function removeMember(actorId, projectId, memberUserId) {
  await loadProject(projectId);
  await requireProjectRole(actorId, projectId, ['owner']);
  const [rows] = await db.query('SELECT * FROM kbit_project_members WHERE project_id = ? AND user_id = ? LIMIT 1', [projectId, String(memberUserId)]);
  if (!rows[0]) throw bad('MEMBER_NOT_FOUND', '成员不存在');
  if (rows[0].role === 'owner') {
    const [owners] = await db.query("SELECT COUNT(*) AS n FROM kbit_project_members WHERE project_id = ? AND role = 'owner'", [projectId]);
    if (Number(owners[0].n) <= 1) throw bad('LAST_OWNER', '不能移除项目最后一个 owner');
  }
  await db.query('DELETE FROM kbit_project_members WHERE id = ?', [rows[0].id]);
  return { ok: true, userId: String(memberUserId) };
}

module.exports = { ROLES, PERMISSIONS, can, ensureOwner, getRole, requireProjectRole, listMembers, addMember, updateMemberRole, removeMember, isOwnerRole: (r) => r === 'owner' };
