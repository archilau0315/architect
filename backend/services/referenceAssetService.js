/**
 * 参考资产层（改造方案 E1）
 *
 * 一句话：参考图不再是"上传一次就走"，而是可命名、可指派角色、可跨任务复用的资产。
 * 角色（role）决定投递方式，交给 promptCompiler 按能力矩阵分派 inline / 文字约束。
 * 降级原则：表没建、列缺失时一律当作"没有参考资产"，不抛错、不影响既有任务。
 */
const db = require('../db');

/** 角色顺序与 promptCompiler.ROLE_ORDER 保持一致：结构优先，环境最后 */
const ROLES = ['structure', 'composition', 'subject', 'style', 'material', 'environment'];
const ROLE_LABEL = {
  structure: '结构',
  composition: '构图',
  subject: '主体',
  style: '风格',
  material: '材质',
  environment: '环境'
};
const DEFAULT_ROLE = 'style';
const SOURCES = ['manual', 'job', 'knowledge', 'canvas'];
const MAX_PER_PROJECT = 9; // 对齐 Vizcom Collection 的参考集上限
const MAX_URL = 1000;
const MAX_LABEL = 120;

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}

/** 缺表/缺列判定：升级前的老库直接降级，不当故障 */
function isMissing(err) {
  if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_UNKNOWN_TABLE'].includes(err && err.code)) return true;
  return /doesn't exist|Unknown column|no such table/i.test(String((err && err.message) || ''));
}

function textOf(value, max) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').trim().slice(0, max);
}

/** 角色归一：未知角色按风格处理，与编译器兜底口径一致 */
function roleOf(value) {
  const role = textOf(value, 24).toLowerCase();
  return ROLES.includes(role) ? role : DEFAULT_ROLE;
}

function parseAsset(row) {
  if (!row) return null;
  const role = roleOf(row.role);
  return {
    id: Number(row.id),
    projectId: row.project_id ? Number(row.project_id) : null,
    url: row.url,
    role,
    roleLabel: ROLE_LABEL[role],
    label: row.label || ROLE_LABEL[role],
    source: SOURCES.includes(row.source) ? row.source : 'manual',
    sourceJobId: row.source_job_id || null,
    designLanguageId: row.design_language_id ? Number(row.design_language_id) : null,
    enabled: row.enabled !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * 项目参考集：本项目资产 + 跨项目通用资产（project_id 为 NULL）
 * 顺序按角色优先级，方便前端直接照此展示
 */
async function listAssets(userId, { projectId = null } = {}) {
  try {
    const [rows] = projectId
      ? await db.query(
          'SELECT * FROM kbit_reference_assets WHERE user_id = ? AND (project_id = ? OR project_id IS NULL) ORDER BY id DESC',
          [userId, Number(projectId)]
        )
      : await db.query('SELECT * FROM kbit_reference_assets WHERE user_id = ? AND project_id IS NULL ORDER BY id DESC', [userId]);
    return rows
      .map(parseAsset)
      .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.id - b.id);
  } catch (err) {
    if (isMissing(err)) return [];
    throw err;
  }
}

async function getAsset(userId, assetId) {
  if (!assetId) return null;
  try {
    const [rows] = await db.query('SELECT * FROM kbit_reference_assets WHERE id = ? AND user_id = ? LIMIT 1', [assetId, userId]);
    return parseAsset(rows[0]);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}

/** 单项目参考集容量检查：只数启用的，停用的不占名额 */
async function countInProject(userId, projectId, excludeId = null) {
  const [rows] = projectId
    ? await db.query(
        'SELECT COUNT(*) AS n FROM kbit_reference_assets WHERE user_id = ? AND project_id = ? AND enabled = 1 AND id <> ?',
        [userId, projectId, excludeId || 0]
      )
    : await db.query(
        'SELECT COUNT(*) AS n FROM kbit_reference_assets WHERE user_id = ? AND project_id IS NULL AND enabled = 1 AND id <> ?',
        [userId, excludeId || 0]
      );
  return Number(rows[0] && rows[0].n) || 0;
}

async function saveAsset(userId, payload = {}) {
  const url = textOf(payload.url, MAX_URL);
  if (!url) throw bad('URL_REQUIRED', '请先选择或填写参考图地址');
  const role = roleOf(payload.role);
  const label = textOf(payload.label, MAX_LABEL) || ROLE_LABEL[role];
  const projectId = payload.projectId ? Number(payload.projectId) : null;
  const source = SOURCES.includes(payload.source) ? payload.source : 'manual';
  const sourceJobId = textOf(payload.sourceJobId, 64) || null;
  const designLanguageId = payload.designLanguageId ? Number(payload.designLanguageId) : null;
  const enabled = payload.enabled === undefined ? 1 : payload.enabled ? 1 : 0;

  try {
    if (payload.id) {
      const [result] = await db.query(
        `UPDATE kbit_reference_assets
            SET project_id = ?, url = ?, role = ?, label = ?, source = ?, source_job_id = ?,
                design_language_id = ?, enabled = ?
          WHERE id = ? AND user_id = ?`,
        [projectId, url, role, label, source, sourceJobId, designLanguageId, enabled, Number(payload.id), userId]
      );
      if (result.affectedRows === 0) throw bad('ASSET_NOT_FOUND', '参考资产不存在或无权访问');
      return { id: Number(payload.id) };
    }

    if (enabled && (await countInProject(userId, projectId)) >= MAX_PER_PROJECT) {
      throw bad('ASSET_LIMIT_REACHED', `同一个参考集最多 ${MAX_PER_PROJECT} 张，请先删掉不用的参考图`);
    }
    const [result] = await db.query(
      `INSERT INTO kbit_reference_assets
        (user_id, project_id, url, role, label, source, source_job_id, design_language_id, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, projectId, url, role, label, source, sourceJobId, designLanguageId, enabled]
    );
    return { id: Number(result.insertId) };
  } catch (err) {
    if (isMissing(err)) throw bad('ASSET_TABLE_MISSING', '参考资产表未初始化：请先执行 database/p1_reference_assets.sql');
    throw err;
  }
}

async function deleteAsset(userId, assetId) {
  try {
    const [result] = await db.query('DELETE FROM kbit_reference_assets WHERE id = ? AND user_id = ?', [assetId, userId]);
    if (result.affectedRows === 0) throw bad('ASSET_NOT_FOUND', '参考资产不存在或无权访问');
  } catch (err) {
    if (isMissing(err)) throw bad('ASSET_TABLE_MISSING', '参考资产表未初始化：请先执行 database/p1_reference_assets.sql');
    throw err;
  }
}

/**
 * 解析"这次出图用哪些参考资产"：显式 assetIds 优先，否则取项目参考集里启用的
 * @returns {Array<{id,url,role,roleLabel,label}>}
 */
async function resolveForJob(userId, { projectId = null, assetIds = [] } = {}) {
  const ids = (Array.isArray(assetIds) ? assetIds : [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0)
    .slice(0, MAX_PER_PROJECT);

  if (ids.length > 0) {
    const picked = [];
    for (const id of ids) {
      const asset = await getAsset(userId, id);
      if (asset && asset.enabled) picked.push(asset);
    }
    return picked;
  }
  if (!projectId) return [];
  const list = await listAssets(userId, { projectId });
  return list.filter((asset) => asset.enabled && asset.projectId === Number(projectId)).slice(0, MAX_PER_PROJECT);
}

/** 转成 promptCompiler 的 references 形态：多带一个 assetId 供任务溯源 */
function toReferences(assets) {
  return (Array.isArray(assets) ? assets : [])
    .filter((asset) => asset && asset.url)
    .map((asset) => ({
      assetId: asset.id,
      url: asset.url,
      role: asset.role,
      label: asset.label || ROLE_LABEL[asset.role] || ROLE_LABEL[DEFAULT_ROLE]
    }));
}

module.exports = {
  ROLES, ROLE_LABEL, DEFAULT_ROLE, MAX_PER_PROJECT,
  listAssets, getAsset, saveAsset, deleteAsset,
  resolveForJob, toReferences,
  parseAsset, roleOf, isMissing
};
