/**
 * F-01A-03 交付版本整理
 * - 以「任务类型 kind + 格式 formats」为交付项分组，每组保留最新版本，旧版本标记 superseded
 * - 可按当前交付项分组，从最新已完成任务重新生成 PPTX/HTML（调用 deliverableService.createFromItem）
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');
const deliverableService = require('./deliverableService');

function parseFormats(value) {
  try { const v = typeof value === 'string' ? JSON.parse(value) : value; return Array.isArray(v) ? v.slice().sort().join(',') : String(v || ''); } catch { return ''; }
}
function mapVersion(row) {
  return {
    id: Number(row.id), title: row.title, version: Number(row.version) || 1, status: row.status,
    formats: parseFormats(row.formats_json), fileUrl: row.file_url || null, itemKind: row.item_kind || 'unknown',
    legacyDeliverableId: row.legacy_deliverable_id ? Number(row.legacy_deliverable_id) : null, createdAt: row.created_at
  };
}
async function authorizeProject(userId, projectId, requireWrite = false) {
  const [rows] = await db.query('SELECT id, user_id FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId]);
  if (!rows[0]) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
  if (flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
    if (requireWrite && !['owner', 'editor'].includes(role)) throw Object.assign(new Error('只有项目 owner/editor 可以整理交付版本'), { code: 'RBAC_FORBIDDEN' });
  } else if (String(rows[0].user_id) !== String(userId)) {
    throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
  }
  return rows[0];
}
async function loadVersions(ownerId, projectId) {
  const [rows] = await db.query(
    `SELECT v.*, COALESCE(i.kind, 'unknown') AS item_kind
       FROM kbit_deliverable_versions v
       LEFT JOIN kbit_deliverables d ON d.id = v.legacy_deliverable_id
       LEFT JOIN kbit_brief_items i ON i.id = d.item_id
      WHERE v.project_id = ? AND v.user_id = ?
      ORDER BY v.id DESC`,
    [projectId, ownerId]
  );
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.item_kind}|${parseFormats(row.formats_json)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return { rows, groups };
}
function summarize(groups) {
  const current = [];
  let supersededCount = 0;
  for (const [key, versions] of groups) {
    const latest = versions[0];
    current.push({ groupKey: key, ...mapVersion(latest) });
    supersededCount += versions.length - 1;
  }
  current.sort((a, b) => b.id - a.id);
  return { current, supersededCount, groupCount: groups.size };
}

async function getCurrentVersions(userId, projectId) {
  const project = await authorizeProject(userId, projectId, false);
  const { groups } = await loadVersions(project.user_id, projectId);
  return summarize(groups);
}

async function selectCurrentVersions(userId, projectId) {
  const project = await authorizeProject(userId, projectId, true);
  const { groups } = await loadVersions(project.user_id, projectId);
  const currentIds = [];
  for (const versions of groups.values()) currentIds.push(Number(versions[0].id));
  if (currentIds.length > 0) {
    await db.query(
      "UPDATE kbit_deliverable_versions SET status = 'superseded' WHERE project_id = ? AND user_id = ? AND id NOT IN (?) AND status <> 'superseded'",
      [projectId, project.user_id, currentIds]
    );
  }
  const result = summarize(groups);
  return { ...result, markedSuperseded: result.supersededCount };
}

async function regenerateDeliverables(userId, projectId, { types = ['pptx', 'html'] } = {}) {
  const project = await authorizeProject(userId, projectId, true);
  const ownerId = project.user_id;
  const { groups, rows } = await loadVersions(ownerId, projectId);
  const wanted = new Set(types);
  const targets = [];
  if (groups.size > 0) {
    for (const [key, versions] of groups) {
      const formats = versions[0].formats_json ? parseFormats(versions[0].formats_json) : '';
      const type = formats.includes('pptx') ? 'pptx' : formats.includes('html') ? 'html' : null;
      if (!type || !wanted.has(type)) continue;
      const kind = versions[0].item_kind;
      targets.push({ key, kind, type });
    }
  }
  if (targets.length === 0) {
    if (wanted.has('pptx')) targets.push({ key: 'outline|pptx', kind: 'outline', type: 'pptx' });
    if (wanted.has('html')) targets.push({ key: 'page|html', kind: 'page', type: 'html' });
  }
  const created = []; const errors = [];
  for (const target of targets) {
    try {
      const [items] = await db.query(
        "SELECT i.id, i.title FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ? AND b.user_id = ? AND i.kind = ? AND i.status IN ('review','done') AND i.output_json IS NOT NULL ORDER BY i.id DESC LIMIT 1",
        [projectId, ownerId, target.kind]
      );
      if (!items[0]) { errors.push({ group: target.key, message: '没有可用的已完成任务项' }); continue; }
      const result = await deliverableService.createFromItem(ownerId, items[0].id, target.type);
      created.push({ group: target.key, itemId: Number(items[0].id), deliverableId: result.id, type: result.type, version: result.version, fileUrl: result.fileUrl });
    } catch (err) {
      errors.push({ group: target.key, message: err.message || String(err) });
    }
  }
  await selectCurrentVersions(userId, projectId);
  const current = await getCurrentVersions(userId, projectId);
  return { created, errors, current: current.current, totalBefore: rows.length };
}

module.exports = { getCurrentVersions, selectCurrentVersions, regenerateDeliverables };
