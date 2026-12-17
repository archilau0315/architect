/**
 * B-02 设计 Brief（与现有「任务单」kbit_briefs 区分）
 * - 版本化草稿 -> G1 确认锁定 -> 修订新版本
 * - 字段从项目设计条件/场地解读/项目参数抽取，缺项显式列出（不把默认值当成依据）
 * - 写 kbit_reviews(gate=g1) 与 kbit_audit_logs
 */
const db = require('../db');
const staleService = require('./staleService');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

const REQUIRED_FIELDS = [
  { key: 'totalArea', label: '总建筑面积', unit: '㎡' },
  { key: 'floors', label: '层数', unit: '层' },
  { key: 'bedrooms', label: '卧室数量', unit: '间' },
  { key: 'bathrooms', label: '卫生间数量', unit: '个' },
  { key: 'cars', label: '车位数量', unit: '个' },
  { key: 'siteArea', label: '用地面积', unit: '㎡' }
];

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function firstNumber(text, patterns) {
  for (const pattern of patterns) {
    const match = String(text || '').match(pattern);
    if (match) {
      const value = Number(match[1] !== undefined ? match[1] : match[2]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

function cnToNumber(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (text === '十') return 10;
  if (text.includes('十')) {
    const [tens, ones] = text.split('十');
    return (tens ? digits[tens] ?? 0 : 1) * 10 + (ones ? digits[ones] ?? 0 : 0);
  }
  return digits[text] ?? null;
}

function extractFields(project) {
  const designConditions = String(project.design_conditions || '');
  const siteAnalysis = String(project.site_analysis || '');
  const explicit = parseJson(project.site_params, {}) || {};
  const text = `${designConditions}\n${siteAnalysis}`;
  const fields = {};
  const sources = [];

  const put = (key, label, value, unit, source) => {
    fields[key] = { label, value, unit: unit || null, source: value != null && value !== '' ? source : null };
    if (value != null && value !== '') sources.push({ field: key, source });
  };

  const totalArea = explicit.totalArea ?? firstNumber(designConditions, [
    /(?:总建筑面积|建筑面积)[^\d]{0,8}(\d+(?:\.\d+)?)\s*(?:㎡|平方米|平米|m2?)?/,
    /(\d+(?:\.\d+)?)\s*(?:㎡|平方米|平米)/
  ]);
  put('totalArea', '总建筑面积', totalArea, '㎡', '项目设计条件 / 项目参数');

  const siteArea = explicit.siteArea ?? firstNumber(text, [
    /(?:用地面积|地块面积|占地面积)[^\d]{0,8}(\d+(?:\.\d+)?)\s*(?:㎡|平方米|平米|m2?)?/
  ]);
  put('siteArea', '用地面积', siteArea, '㎡', '项目设计条件 / 场地解读 / 项目参数');

  const floors = explicit.floors ?? (() => {
    const match = designConditions.match(/([一二两三四五六七八九十\d]+)\s*层/);
    return match ? cnToNumber(match[1]) : null;
  })();
  put('floors', '层数', floors, '层', '项目设计条件 / 项目参数');

  const bedrooms = explicit.bedrooms ?? firstNumber(designConditions, [/(\d+)\s*(?:间)?卧室/, /(\d+)\s*卧/]);
  put('bedrooms', '卧室数量', bedrooms, '间', '项目设计条件 / 项目参数');

  const bathrooms = explicit.bathrooms ?? firstNumber(designConditions, [/(\d+)\s*(?:个)?(?:卫生间|卫)/]);
  put('bathrooms', '卫生间数量', bathrooms, '个', '项目设计条件 / 项目参数');

  let cars = explicit.cars ?? firstNumber(designConditions, [/(\d+)\s*(?:辆|个)?(?:车位|汽车)/]);
  if (cars == null) {
    if (/双车位/.test(designConditions)) cars = 2;
    else if (/单车位/.test(designConditions)) cars = 1;
  }
  put('cars', '车位数量', cars, '个', '项目设计条件 / 项目参数');

  const dimMatch = text.match(/(\d+(?:\.\d+)?)\s*m\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*m/);
  const lotW = explicit.lotW ?? (dimMatch ? Number(dimMatch[1]) : null);
  const lotH = explicit.lotH ?? (dimMatch ? Number(dimMatch[2]) : null);
  put('lotW', '地块面宽', lotW, 'm', '项目设计条件 / 场地解读 / 项目参数');
  put('lotH', '地块进深', lotH, 'm', '项目设计条件 / 场地解读 / 项目参数');

  const rangeMatch = text.match(/(\d+(?:\.\d+)?)\s*[–—\-~至]\s*(\d+(?:\.\d+)?)\s*m/);
  const minLevel = explicit.minLevel ?? (rangeMatch ? Number(rangeMatch[1]) : null);
  const maxLevel = explicit.maxLevel ?? (rangeMatch ? Number(rangeMatch[2]) : null);
  put('minLevel', '最低标高', minLevel, 'm', '场地解读 / 项目参数');
  put('maxLevel', '最高标高', maxLevel, 'm', '场地解读 / 项目参数');

  const levelDrop = explicit.levelDrop ?? firstNumber(text, [/高差[^\d]{0,6}(\d+(?:\.\d+)?)\s*m/])
    ?? (minLevel != null && maxLevel != null ? Math.round((maxLevel - minLevel) * 10) / 10 : null);
  put('levelDrop', '场地高差', levelDrop, 'm', '场地解读 / 项目参数');

  const datum = explicit.datum ?? firstNumber(text, [/±0(?:\.00)?[^\d]{0,10}(\d+(?:\.\d+)?)/]);
  put('datum', '±0.00 基准', datum, 'm', '设计条件 / 场地解读');

  fields.designConditions = { label: '设计条件原文', value: designConditions.slice(0, 4000), unit: null, source: designConditions ? '项目设计条件' : null };
  fields.siteAnalysis = { label: '场地解读', value: siteAnalysis.slice(0, 4000), unit: null, source: siteAnalysis ? '场地解读' : null };

  const missing = REQUIRED_FIELDS
    .filter((item) => fields[item.key]?.value == null || fields[item.key]?.value === '')
    .map((item) => ({ key: item.key, label: item.label, reason: '未在设计条件/场地资料中提取到，需人工确认' }));

  return { fields, missing, sources };
}

async function audit(userId, projectId, action, targetType, targetId, targetVersion, summary, detail = {}, connection = null) {
  const runner = connection || db;
  try {
    await runner.query(
      'INSERT INTO kbit_audit_logs (user_id, project_id, actor_type, actor_id, action, target_type, target_id, target_version, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, projectId, 'user', userId, action, targetType, String(targetId), targetVersion, String(summary || '').slice(0, 500), JSON.stringify(detail || {})]
    );
  } catch {
    /* 审计失败不阻断主流程（后续可告警） */
  }
}

async function loadProject(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT id, name, design_conditions, site_analysis, site_params FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId])
    : await db.query('SELECT id, name, design_conditions, site_analysis, site_params FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
  if (!rows[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  }
  return rows[0];
}

function mapVersion(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    briefId: Number(row.brief_id),
    projectId: Number(row.project_id),
    version: Number(row.version),
    content: parseJson(row.content_json, {}),
    sources: parseJson(row.sources_json, []),
    missing: parseJson(row.missing_json, []),
    status: row.status,
    confirmedAt: row.confirmed_at,
    createdBy: row.created_by || null,
    createdAt: row.created_at
  };
}

function mapBrief(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    projectId: Number(row.project_id),
    status: row.status,
    currentVersion: Number(row.current_version),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function getBriefState(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  }
  const [briefs] = useRbac
    ? await db.query('SELECT * FROM kbit_design_briefs WHERE project_id = ? LIMIT 1', [projectId])
    : await db.query('SELECT * FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? LIMIT 1', [userId, projectId]);
  if (!briefs[0]) return { brief: null, currentVersion: null, versions: [] };
  const [versions] = useRbac
    ? await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? ORDER BY version DESC LIMIT 20', [briefs[0].id])
    : await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? AND user_id = ? ORDER BY version DESC LIMIT 20', [briefs[0].id, userId]);
  const mapped = versions.map(mapVersion);
  return {
    brief: mapBrief(briefs[0]),
    currentVersion: mapped.find((item) => item.version === Number(briefs[0].current_version)) || mapped[0] || null,
    versions: mapped
  };
}

async function createVersion(userId, projectId, briefId, version, extracted) {
  const [result] = await db.query(
    `INSERT INTO kbit_design_brief_versions
       (brief_id, project_id, user_id, version, content_json, sources_json, missing_json, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [
      briefId, projectId, userId, version,
      JSON.stringify({ fields: extracted.fields }),
      JSON.stringify(extracted.sources || []),
      JSON.stringify(extracted.missing || [])
    ]
  );
  return result.insertId;
}

async function createDraft(userId, projectId, { forceNew = false } = {}) {
  const useRbac = flags.isEnabled('RBAC');
  const project = await loadProject(userId, projectId);
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 可以创建设计 Brief');
  }
  const [existing] = useRbac
    ? await db.query('SELECT * FROM kbit_design_briefs WHERE project_id = ? LIMIT 1', [projectId])
    : await db.query('SELECT * FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? LIMIT 1', [userId, projectId]);
  const extracted = extractFields(project);

  if (!existing[0]) {
    const [insert] = await db.query(
      "INSERT INTO kbit_design_briefs (user_id, project_id, status, current_version) VALUES (?, ?, 'draft', 1)",
      [userId, projectId]
    );
    const versionId = await createVersion(userId, projectId, insert.insertId, 1, extracted);
    await audit(userId, projectId, 'design_brief.draft_created', 'design_brief_version', versionId, 1, '创建设计 Brief v1 草稿');
    // 记录 versionId 方便测试/返回
    const state = await getBriefState(userId, projectId);
    state.currentVersion.id = Number(state.currentVersion.id);
    return state;
  }

  const brief = existing[0];
  const [versions] = await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? ORDER BY version DESC LIMIT 1', [brief.id]);
  const latest = versions[0];
  if (latest && latest.status === 'draft' && !forceNew) {
    return getBriefState(userId, projectId);
  }
  if (latest && latest.status !== 'draft') {
    throw bad('VERSION_CONFLICT', '当前版本已确认/锁定，请使用修订（revise）创建新版本');
  }
  if (latest && latest.status === 'draft' && forceNew) {
    const nextVersion = Number(latest.version) + 1;
    await db.query('UPDATE kbit_design_brief_versions SET status = ? WHERE id = ?', ['superseded', latest.id]);
    const versionId = await createVersion(userId, projectId, brief.id, nextVersion, extracted);
    await db.query('UPDATE kbit_design_briefs SET status = ?, current_version = ? WHERE id = ?', ['draft', nextVersion, brief.id]);
    await audit(userId, projectId, 'design_brief.draft_created', 'design_brief_version', versionId, nextVersion, '创建设计 Brief 新草稿');
    return getBriefState(userId, projectId);
  }
  return getBriefState(userId, projectId);
}

async function loadBrief(userId, briefId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_design_briefs WHERE id = ? LIMIT 1', [briefId])
    : await db.query('SELECT * FROM kbit_design_briefs WHERE id = ? AND user_id = ? LIMIT 1', [briefId, userId]);
  if (!rows[0]) throw bad('NOT_FOUND', '设计 Brief 不存在或无权访问');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(rows[0].project_id));
    if (!role) throw bad('NOT_FOUND', '设计 Brief 不存在或无权访问');
  }
  return rows[0];
}

async function getLatestVersion(userId, briefId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? ORDER BY version DESC LIMIT 1', [briefId])
    : await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? AND user_id = ? ORDER BY version DESC LIMIT 1', [briefId, userId]);
  if (!rows[0]) throw bad('NOT_FOUND', '设计 Brief 没有可用版本');
  return rows[0];
}

async function updateBrief(userId, briefId, patch = {}) {
  const brief = await loadBrief(userId, briefId);
  if (flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(userId, Number(brief.project_id));
    if (!['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 可以修改设计 Brief');
  }
  const latest = await getLatestVersion(userId, briefId);
  if (latest.status !== 'draft') {
    throw bad('VERSION_CONFLICT', '已确认/锁定版本不可原地修改，请先修订新版本');
  }
  if (patch.expectedVersion != null && Number(patch.expectedVersion) !== Number(latest.version)) {
    throw bad('VERSION_CONFLICT', '版本已变化，请刷新后重试');
  }
  const content = patch.content != null ? patch.content : parseJson(latest.content_json, {});
  const sources = patch.sources != null ? patch.sources : parseJson(latest.sources_json, []);
  const missing = patch.missing != null ? patch.missing : parseJson(latest.missing_json, []);
  await db.query(
    'UPDATE kbit_design_brief_versions SET content_json = ?, sources_json = ?, missing_json = ? WHERE id = ?',
    [JSON.stringify(content), JSON.stringify(sources), JSON.stringify(missing), latest.id]
  );
  await db.query('UPDATE kbit_design_briefs SET updated_at = NOW() WHERE id = ?', [brief.id]);
  await audit(userId, brief.project_id, 'design_brief.updated', 'design_brief_version', latest.id, latest.version, '修改设计 Brief 草稿');
  return getBriefState(userId, brief.project_id);
}

async function confirmBrief(userId, briefId, { expectedVersion, comment = '' } = {}) {
  const brief = await loadBrief(userId, briefId);
  if (flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(userId, Number(brief.project_id));
    if (!['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 可以确认设计 Brief');
  }
  const latest = await getLatestVersion(userId, briefId);
  if (latest.status !== 'draft') throw bad('VERSION_CONFLICT', '当前版本不是草稿，无法再次确认');
  if (expectedVersion != null && Number(expectedVersion) !== Number(latest.version)) {
    throw bad('VERSION_CONFLICT', '版本已变化，请刷新后重试');
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE kbit_design_brief_versions SET status = ?, confirmed_by = ?, confirmed_at = NOW() WHERE id = ?', ['confirmed', userId, latest.id]);
    await conn.query("UPDATE kbit_design_briefs SET status = 'locked', updated_at = NOW() WHERE id = ?", [brief.id]);
    const [review] = await conn.query(
      "INSERT INTO kbit_reviews (user_id, project_id, gate, target_type, target_id, target_version, status, comment, reviewer, decided_at) VALUES (?, ?, 'g1', 'design_brief_version', ?, ?, 'approved', ?, ?, NOW())",
      [userId, brief.project_id, latest.id, latest.version, String(comment || '').slice(0, 2000), userId]
    );
    await audit(userId, brief.project_id, 'design_brief.confirmed_g1', 'design_brief_version', latest.id, latest.version, 'G1 确认并锁定设计 Brief', { reviewId: Number(review.insertId), comment }, conn);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return getBriefState(userId, brief.project_id);
}

async function reviseBrief(userId, briefId) {
  const useRbac = flags.isEnabled('RBAC');
  const brief = await loadBrief(userId, briefId);
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(brief.project_id));
    if (!['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 可以修订设计 Brief');
  }
  const latest = await getLatestVersion(userId, briefId);
  const nextVersion = Number(latest.version) + 1;
  const injected = {
    fields: parseJson(latest.content_json, {}).fields || {},
    missing: parseJson(latest.missing_json, []),
    sources: parseJson(latest.sources_json, [])
  };
  if (latest.status === 'draft') {
    // 草稿修订：新版本替换草稿，旧草稿标记 superseded
    await db.query('UPDATE kbit_design_brief_versions SET status = ? WHERE id = ?', ['superseded', latest.id]);
  }
  const versionId = await createVersion(userId, brief.project_id, brief.id, nextVersion, { fields: injected.fields, missing: injected.missing, sources: injected.sources });
  await db.query("UPDATE kbit_design_briefs SET status = 'draft', current_version = ?, updated_at = NOW() WHERE id = ?", [nextVersion, brief.id]);
  await audit(userId, brief.project_id, 'design_brief.revised', 'design_brief_version', versionId, nextVersion, '设计 Brief 创建新修订版本');
  await staleService.markProjectTasksStale(brief.user_id || userId, brief.project_id, 'design_brief_revised');

  // 受影响任务（同一项目、未完成的任务单任务项）
  const [affectedRows] = useRbac
    ? await db.query(
        `SELECT i.id, i.title, i.status, i.brief_id
           FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE b.project_id = ? AND i.status NOT IN ('done')
          ORDER BY i.id DESC LIMIT 50`,
        [brief.project_id]
      )
    : await db.query(
        `SELECT i.id, i.title, i.status, i.brief_id
           FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE b.project_id = ? AND b.user_id = ? AND i.user_id = ? AND i.status NOT IN ('done')
          ORDER BY i.id DESC LIMIT 50`,
        [brief.project_id, userId, userId]
      );
  const state = await getBriefState(userId, brief.project_id);
  state.affectedTasks = affectedRows.map((row) => ({ id: Number(row.id), title: row.title, status: row.status, taskPlanId: Number(row.brief_id) }));
  return state;
}

async function isG1Approved(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) return false;
  }
  const [rows] = useRbac
    ? await db.query("SELECT 1 FROM kbit_design_briefs WHERE project_id = ? AND status IN ('confirmed','locked') LIMIT 1", [projectId])
    : await db.query("SELECT 1 FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? AND status IN ('confirmed','locked') LIMIT 1", [userId, projectId]);
  return rows.length > 0;
}

async function assertG1(userId, projectId) {
  const approved = await isG1Approved(userId, projectId);
  if (!approved) {
    throw bad('GATE_PENDING', '设计条件尚未确认（G1）：请先在项目页确认设计 Brief 后再执行', { gate: 'g1', projectId: Number(projectId) });
  }
}

async function listVersions(userId, briefId) {
  const useRbac = flags.isEnabled('RBAC');
  await loadBrief(userId, briefId);
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? ORDER BY version DESC LIMIT 50', [briefId])
    : await db.query('SELECT * FROM kbit_design_brief_versions WHERE brief_id = ? AND user_id = ? ORDER BY version DESC LIMIT 50', [briefId, userId]);
  return rows.map(mapVersion);
}

module.exports = {
  extractFields,
  getBriefState,
  createDraft,
  updateBrief,
  confirmBrief,
  reviseBrief,
  isG1Approved,
  assertG1,
  listVersions
};
