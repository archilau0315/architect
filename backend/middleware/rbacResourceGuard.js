/**
 * RBAC-02 资源级守卫（RBAC 开启时生效）
 * - 从 B/C/D/E 资源 ID（或 projectId 参数）解析项目
 * - 非项目成员 403；viewer 只读；editor/owner 可写
 * - 关闭时直接放行，保持旧行为
 * 注意：本守卫解决跨项目访问与只读越权；服务层的成员可见性仍需逐资源改造。
 */
const db = require('../db');
const flags = require('../services/featureFlags');
const rbac = require('../services/rbacService');
const { resolveUser } = require('../services/studioAuth');

async function firstProject(sql, params) {
  try {
    const [rows] = await db.query(sql, params);
    return rows[0] ? Number(rows[0].project_id) || null : null;
  } catch { return null; }
}

async function resolveProjectId(req) {
  const path = String(req.path || '');
  const method = String(req.method || 'GET').toUpperCase();
  let m;
  if ((m = path.match(/^\/briefs\/items\/(\d+)/))) return firstProject('SELECT b.project_id FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE i.id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/briefs\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_briefs WHERE id = ? LIMIT 1', [Number(m[1])]);
  if (path === '/briefs' && method === 'POST' && req.body?.projectId) return Number(req.body.projectId);
  if ((m = path.match(/^\/directions\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_directions WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/task-runs\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_task_runs WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/deliverables\/versions\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_deliverable_versions WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/deliverables\/(\d+)/))) return firstProject('SELECT b.project_id FROM kbit_deliverables d JOIN kbit_briefs b ON b.id = d.brief_id WHERE d.id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/knowledge\/sources\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_knowledge_sources WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/knowledge\/assets\/(\d+)/))) return firstProject('SELECT s.project_id FROM kbit_knowledge_assets a JOIN kbit_knowledge_sources s ON s.id = a.source_id WHERE a.id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/knowledge\/skills\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_knowledge_skills WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/knowledge\/skill-candidates\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_skill_candidates WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/reports\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_report_versions WHERE id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/projects\/(\d+)\/metrics-check/))) return Number(m[1]);
  if ((m = path.match(/^\/projects\/(\d+)\/deliverables\/(current|select-current|regenerate)/))) return Number(m[1]);
  if (path === '/reports/compare' || path === '/reports' ) return req.query?.projectId ? Number(req.query.projectId) : null;
  if ((path === '/reports/assemble' || path === '/reports/retro') && req.body?.projectId) return Number(req.body.projectId);
  if ((m = path.match(/^\/artifacts\/versions\/(\d+)/))) return firstProject('SELECT a.project_id FROM kbit_artifact_versions v JOIN kbit_artifacts a ON a.id = v.artifact_id WHERE v.id = ? LIMIT 1', [Number(m[1])]);
  if ((m = path.match(/^\/artifacts\/(\d+)/))) return firstProject('SELECT project_id FROM kbit_artifacts WHERE id = ? LIMIT 1', [Number(m[1])]);
  if (path === '/artifacts') {
    if (req.query?.projectId) return Number(req.query.projectId);
    if (method === 'POST' && req.body?.projectId) return Number(req.body.projectId);
  }
  if (path === '/asset-tags' || path === '/asset-tags/search' || path === '/asset-tags/assets') {
    if (req.query?.projectId) return Number(req.query.projectId);
    if (method === 'POST' && req.body?.projectId) return Number(req.body.projectId);
  }
  return null;
}

async function resolveCurrentUser(req) {
  const dev = process.env.DEV_NO_AUTH === 'true' || process.env.DEV_NO_AUTH === '1';
  const token = req.headers?.['x-session-token'] || req.query?.sessionToken || req.body?.sessionToken || '';
  if (dev && (!token || token === 'dev-local')) return { userId: 'dev-local', email: 'dev@local' };
  return resolveUser(req);
}

async function resourceGuard(req, res, next) {
  try {
    if (!flags.isEnabled('RBAC')) return next();
    const projectId = await resolveProjectId(req);
    if (!projectId) return next();
    const user = req.studioUser || await resolveCurrentUser(req);
    if (!user) return next();
    const method = String(req.method || 'GET').toUpperCase();
    const isCandidateReview = /^\/knowledge\/skill-candidates\/\d+\/review/.test(String(req.path || ''));
    const roles = ['GET', 'HEAD'].includes(method) ? [] : isCandidateReview ? ['owner', 'reviewer'] : ['owner', 'editor'];
    await rbac.requireProjectRole(user.userId, projectId, roles);
    return next();
  } catch (err) {
    if (err.code === 'PROJECT_NOT_FOUND') return res.status(404).json({ error: { code: 'RBAC_FORBIDDEN', message: '资源不存在或无权访问' } });
    if (err.code === 'RBAC_FORBIDDEN') return res.status(403).json({ error: { code: 'RBAC_FORBIDDEN', message: err.message || '无权访问该项目资源' } });
    // 其他异常不阻断旧流程
    return next();
  }
}

module.exports = { resourceGuard, resolveProjectId };
