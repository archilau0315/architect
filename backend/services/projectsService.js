/**
 * 项目空间：现状地形图、设计条件，以及项目下的任务单 / 知识来源 / 交付物计数
 */
const db = require('../db');
const { getTemplate } = require('./templateService');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

const COUNT_FIELDS = `
  (SELECT COUNT(*) FROM kbit_briefs b WHERE b.user_id = p.user_id AND b.project_id = p.id) AS brief_count,
  (SELECT COUNT(*) FROM kbit_knowledge_sources s WHERE s.user_id = p.user_id AND s.project_id = p.id) AS source_count,
  (SELECT COUNT(*) FROM kbit_deliverables d
     WHERE d.user_id = p.user_id
       AND d.brief_id IN (SELECT id FROM kbit_briefs b2 WHERE b2.project_id = p.id)) AS deliverable_count
`;

function mapProject(row, withDetail = false) {
  const project = {
    id: Number(row.id),
    name: row.name,
    description: row.description || '',
    templateKey: row.template_key || null,
    templateName: getTemplate(row.template_key)?.name || null,
    designConditions: row.design_conditions || '',
    rootPath: row.root_path || null,
    siteAnalysis: row.site_analysis || null,
    siteAnalysisAt: row.site_analysis_at || null,
    siteParams: row.site_params ? JSON.parse(row.site_params) : null,
    sketches: (() => { try { return row.sketches_json ? JSON.parse(row.sketches_json) : []; } catch { return []; } })(),
    masterPlanUrl: row.master_plan_url || null,
    masterPlanName: row.master_plan_name || null,
    masterPlanMime: row.master_plan_mime || null,
    status: row.status,
    briefCount: Number(row.brief_count) || 0,
    sourceCount: Number(row.source_count) || 0,
    deliverableCount: Number(row.deliverable_count) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  if (withDetail) project.recentBriefs = row.recent_briefs || [];
  return project;
}

async function list(userId) {
  const params = [];
  let sql = `SELECT p.*, ${COUNT_FIELDS} FROM kbit_studio_projects p`;
  if (flags.isEnabled('RBAC')) {
    sql += ' JOIN kbit_project_members m ON m.project_id = p.id AND m.user_id = ?';
    params.push(String(userId));
    sql += " WHERE p.status = 'active'";
  } else {
    sql += " WHERE p.user_id = ? AND p.status = 'active'";
    params.push(userId);
  }
  sql += ' ORDER BY p.updated_at DESC LIMIT 100';
  const [rows] = await db.query(sql, params);
  return rows.map((row) => mapProject(row));
}

async function get(userId, projectId) {
  let sql = `SELECT p.*, ${COUNT_FIELDS} FROM kbit_studio_projects p WHERE p.id = ?`;
  const params = [projectId];
  if (flags.isEnabled('RBAC')) {
    sql += ' AND EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = p.id AND m.user_id = ?)';
    params.push(String(userId));
  } else {
    sql += ' AND p.user_id = ?';
    params.push(userId);
  }
  sql += ' LIMIT 1';
  const [rows] = await db.query(sql, params);
  if (rows.length === 0) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });

  const briefSql = flags.isEnabled('RBAC')
    ? 'SELECT id, title, status, updated_at FROM kbit_briefs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 6'
    : 'SELECT id, title, status, updated_at FROM kbit_briefs WHERE project_id = ? AND user_id = ? ORDER BY updated_at DESC LIMIT 6';
  const [briefs] = await db.query(briefSql, flags.isEnabled('RBAC') ? [projectId] : [projectId, userId]);

  const project = mapProject(rows[0], true);
  project.recentBriefs = briefs.map((row) => ({
    id: Number(row.id),
    title: row.title,
    status: row.status,
    updatedAt: row.updated_at
  }));
  return project;
}

async function create(userId, payload = {}) {
  const name = String(payload.name || '').trim().slice(0, 200);
  if (!name) throw Object.assign(new Error('请填写项目名称'), { code: 'NAME_REQUIRED' });

  const [result] = await db.query(
    `INSERT INTO kbit_studio_projects (user_id, name, description, design_conditions, root_path, template_key)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      userId,
      name,
      String(payload.description || '').slice(0, 5000),
      String(payload.designConditions || '').slice(0, 50000),
      payload.rootPath ? String(payload.rootPath).slice(0, 1024) : null,
      getTemplate(payload.templateKey) ? String(payload.templateKey) : null
    ]
  );
  try {
    await db.query(
      "INSERT IGNORE INTO kbit_project_members (project_id, user_id, role, invited_by) VALUES (?, ?, 'owner', ?)",
      [result.insertId, String(userId), String(userId)]
    );
  } catch { /* 成员表未迁移时不影响项目创建 */ }
  return { id: Number(result.insertId) };
}

async function update(userId, projectId, patch = {}) {
  const fields = [];
  const params = [];
  if (typeof patch.name === 'string' && patch.name.trim()) {
    fields.push('name = ?');
    params.push(patch.name.trim().slice(0, 200));
  }
  if (typeof patch.description === 'string') {
    fields.push('description = ?');
    params.push(patch.description.slice(0, 5000));
  }
  if (typeof patch.designConditions === 'string') {
    fields.push('design_conditions = ?');
    params.push(patch.designConditions.slice(0, 50000));
  }
  if (typeof patch.siteAnalysis === 'string') {
    fields.push('site_analysis = ?');
    params.push(patch.siteAnalysis.slice(0, 20000));
    fields.push('site_analysis_at = NOW()');
  if (patch.siteParams && typeof patch.siteParams === 'object') {
    fields.push('site_params = ?');
    params.push(JSON.stringify(patch.siteParams).slice(0, 40000));
  }
  }

  if (typeof patch.rootPath === 'string') {
    fields.push('root_path = ?');
    params.push(patch.rootPath.trim() ? patch.rootPath.trim().slice(0, 1024) : null);
  }
  if (fields.length === 0) throw Object.assign(new Error('没有可更新的字段'), { code: 'NOTHING_TO_UPDATE' });

  if (flags.isEnabled('RBAC')) {
    await rbac.requireProjectRole(userId, projectId, ['owner', 'editor']);
    params.push(projectId);
    const [result] = await db.query(`UPDATE kbit_studio_projects SET ${fields.join(', ')} WHERE id = ?`, params);
    if (result.affectedRows === 0) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
    return;
  }
  params.push(projectId, userId);
  const [result] = await db.query(
    `UPDATE kbit_studio_projects SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  if (result.affectedRows === 0) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
}

async function setMasterPlan(userId, projectId, { url, name, mime }) {
  if (flags.isEnabled('RBAC')) await rbac.requireProjectRole(userId, projectId, ['owner', 'editor']);
  const where = flags.isEnabled('RBAC') ? 'WHERE id = ?' : 'WHERE id = ? AND user_id = ?';
  const params = [url, String(name || '').slice(0, 255), String(mime || '').slice(0, 120), projectId];
  if (!flags.isEnabled('RBAC')) params.push(userId);
  const [result] = await db.query(
    `UPDATE kbit_studio_projects SET master_plan_url = ?, master_plan_name = ?, master_plan_mime = ?, site_analysis = NULL, site_analysis_at = NULL ${where}`,
    params
  );
  if (result.affectedRows === 0) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
}

module.exports = { list, get, create, update, setMasterPlan };
