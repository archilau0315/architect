/**
 * B-08 交付版本 + G3（最终交付审批）
 * - 每次生成交付物都追加 kbit_deliverable_versions 草稿（不覆盖旧版）
 * - manifest 记录来源/知识/模型调用，便于追溯
 * - G3 确认后版本转 final，写 kbit_reviews(gate=g3) + kbit_audit_logs
 * - 新草稿产生后 G3 自动失效，需重新确认
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

async function audit(userId, projectId, action, targetType, targetId, targetVersion, summary, detail = {}, connection = null) {
  const runner = connection || db;
  try {
    await runner.query(
      'INSERT INTO kbit_audit_logs (user_id, project_id, actor_type, actor_id, action, target_type, target_id, target_version, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, projectId, 'user', userId, action, targetType, String(targetId), targetVersion, String(summary || '').slice(0, 500), JSON.stringify(detail || {})]
    );
  } catch { /* 审计失败不阻断 */ }
}

async function buildManifest(userId, projectId, deliverable) {
  const manifest = {
    schema: 'delivery-manifest-v1',
    generatedAt: new Date().toISOString(),
    deliverableId: Number(deliverable.id),
    type: deliverable.type,
    version: Number(deliverable.version),
    title: deliverable.title,
    projectId: Number(projectId),
    taskPlanId: deliverable.brief_id ? Number(deliverable.brief_id) : null,
    taskId: deliverable.item_id ? Number(deliverable.item_id) : null,
    designBriefVersionId: null,
    directionId: null,
    knowledgeSources: [],
    modelCalls: []
  };
  try {
    const [briefs] = await db.query('SELECT current_version FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? LIMIT 1', [userId, projectId]);
    if (briefs[0]?.current_version) {
      const [versions] = await db.query(
        "SELECT id FROM kbit_design_brief_versions WHERE brief_id = (SELECT id FROM kbit_design_briefs WHERE user_id = ? AND project_id = ? LIMIT 1) AND version = ? AND status = 'confirmed' LIMIT 1",
        [userId, projectId, briefs[0].current_version]
      );
      if (versions[0]) {
        manifest.designBriefVersionId = Number(versions[0].id);
        const [dirs] = await db.query(
          "SELECT id FROM kbit_directions WHERE user_id = ? AND project_id = ? AND brief_version_id = ? AND status = 'approved' LIMIT 1",
          [userId, projectId, versions[0].id]
        );
        manifest.directionId = dirs[0] ? Number(dirs[0].id) : null;
      }
    }
  } catch { /* manifest 来源可缺失 */ }
  try {
    const [sources] = await db.query(
      'SELECT id, name, kind FROM kbit_knowledge_sources WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 30',
      [userId, projectId]
    );
    manifest.knowledgeSources = sources.map((row) => ({ id: Number(row.id), name: row.name, kind: row.kind }));
  } catch { /* 可选 */ }
  try {
    const [calls] = await db.query(
      'SELECT id, purpose, provider, model, status, started_at FROM kbit_model_calls WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 30',
      [userId, projectId]
    );
    manifest.modelCalls = calls.map((row) => ({
      id: Number(row.id), purpose: row.purpose, provider: row.provider, model: row.model, status: row.status, startedAt: row.started_at
    }));
  } catch { /* 可选 */ }
  return manifest;
}

async function recordDeliverableVersion(deliverable, projectId, manifestOverride = null) {
  if (!projectId) return null;
  const manifest = manifestOverride || await buildManifest(deliverable.user_id, projectId, deliverable);
  const [result] = await db.query(
    `INSERT INTO kbit_deliverable_versions
       (user_id, project_id, task_plan_id, legacy_deliverable_id, title, formats_json, version, status, manifest_json, file_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
    [
      deliverable.user_id, projectId, deliverable.brief_id || null, deliverable.id, String(deliverable.title || '').slice(0, 200),
      JSON.stringify([deliverable.type]), Number(deliverable.version) || 1, JSON.stringify(manifest), deliverable.file_url
    ]
  );
  return Number(result.insertId);
}

function mapVersion(row) {
  const manifest = parseJson(row.manifest_json, {});
  return {
    id: Number(row.id),
    legacyDeliverableId: row.legacy_deliverable_id ? Number(row.legacy_deliverable_id) : null,
    taskPlanId: row.task_plan_id ? Number(row.task_plan_id) : null,
    title: row.title,
    formats: parseJson(row.formats_json, []),
    version: Number(row.version),
    status: row.status,
    fileUrl: row.file_url || null,
    reviewId: row.review_id ? Number(row.review_id) : null,
    approvedBy: row.approved_by || null,
    approvedAt: row.approved_at || null,
    createdAt: row.created_at,
    manifest: {
      designBriefVersionId: manifest.designBriefVersionId || null,
      directionId: manifest.directionId || null,
      knowledgeSourceCount: Array.isArray(manifest.knowledgeSources) ? manifest.knowledgeSources.length : 0,
      modelCallCount: Array.isArray(manifest.modelCalls) ? manifest.modelCalls.length : 0,
      backfilled: Boolean(manifest.backfilled)
    }
  };
}

async function loadLatestG3(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query(
        "SELECT * FROM kbit_reviews WHERE project_id = ? AND gate = 'g3' AND target_type = 'project_delivery' AND status = 'approved' ORDER BY id DESC LIMIT 1",
        [projectId]
      )
    : await db.query(
        "SELECT * FROM kbit_reviews WHERE user_id = ? AND project_id = ? AND gate = 'g3' AND target_type = 'project_delivery' AND status = 'approved' ORDER BY id DESC LIMIT 1",
        [userId, projectId]
      );
  return rows[0] || null;
}

async function loadDraftVersions(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query("SELECT * FROM kbit_deliverable_versions WHERE project_id = ? AND status = 'draft' ORDER BY id DESC", [projectId])
    : await db.query("SELECT * FROM kbit_deliverable_versions WHERE user_id = ? AND project_id = ? AND status = 'draft' ORDER BY id DESC", [userId, projectId]);
  return rows;
}

async function getDeliveryState(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const [projects] = await db.query('SELECT id FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId]);
    if (!projects[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  } else {
    const [projects] = await db.query('SELECT id FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
    if (!projects[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  }
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_deliverable_versions WHERE project_id = ? ORDER BY id DESC LIMIT 100', [projectId])
    : await db.query('SELECT * FROM kbit_deliverable_versions WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 100', [userId, projectId]);
  const drafts = rows.filter((row) => row.status === 'draft');
  const review = await loadLatestG3(userId, projectId);
  return {
    versions: rows.map(mapVersion),
    g3: {
      approved: Boolean(review) && drafts.length === 0,
      reviewId: review ? Number(review.id) : null,
      decidedAt: review ? review.decided_at : null,
      pendingDraftCount: drafts.length,
      finalCount: rows.filter((row) => row.status === 'final').length
    }
  };
}

async function approveG3(userId, projectId, { versionIds = null, comment = '' } = {}) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const [projects] = await db.query('SELECT id FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId]);
    if (!projects[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
    if (!['owner', 'reviewer'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner 或 reviewer 可以审批 G3');
  } else {
    const [projects] = await db.query('SELECT id FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
    if (!projects[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  }

  let targets = null;
  if (Array.isArray(versionIds) && versionIds.length > 0) {
    const ids = versionIds.map((id) => Number(id)).filter((id) => Number.isFinite(id));
    const [rows] = useRbac
      ? await db.query('SELECT * FROM kbit_deliverable_versions WHERE project_id = ? AND id IN (?)', [projectId, ids])
      : await db.query('SELECT * FROM kbit_deliverable_versions WHERE user_id = ? AND project_id = ? AND id IN (?)', [userId, projectId, ids]);
    if (rows.length !== ids.length) throw bad('VALIDATION_FAILED', '存在不属于该项目的交付版本');
    targets = rows.filter((row) => row.status === 'draft');
    if (targets.length === 0) throw bad('VERSION_CONFLICT', '所选版本均已是 final，无需再次 G3');
  } else {
    targets = await loadDraftVersions(userId, projectId);
    if (targets.length === 0) throw bad('VERSION_CONFLICT', '没有待确认的交付草稿');
  }

  const currentReview = await loadLatestG3(userId, projectId);
  const conn = await db.getConnection();
  let reviewId = null;
  try {
    await conn.beginTransaction();
    const ids = targets.map((row) => row.id);
    const [review] = await conn.query(
      "INSERT INTO kbit_reviews (user_id, project_id, gate, target_type, target_id, target_version, status, comment, reviewer, decided_at) VALUES (?, ?, 'g3', 'project_delivery', ?, ?, 'approved', ?, ?, NOW())",
      [userId, projectId, projectId, Math.max(...targets.map((row) => Number(row.version) || 1)), String(comment || '').slice(0, 2000), userId]
    );
    reviewId = review.insertId;
    await conn.query(
      useRbac
        ? "UPDATE kbit_deliverable_versions SET status = 'final', review_id = ?, approved_by = ?, approved_at = NOW() WHERE project_id = ? AND id IN (?) AND status = 'draft'"
        : "UPDATE kbit_deliverable_versions SET status = 'final', review_id = ?, approved_by = ?, approved_at = NOW() WHERE user_id = ? AND project_id = ? AND id IN (?) AND status = 'draft'",
      useRbac ? [reviewId, userId, projectId, ids] : [reviewId, userId, userId, projectId, ids]
    );
    await audit(userId, projectId, 'delivery.g3_approved', 'project_delivery', projectId, Math.max(...targets.map((row) => Number(row.version) || 1)), 'G3 通过，交付版本转 final', { reviewId: Number(reviewId), versions: ids, previousReviewId: currentReview ? Number(currentReview.id) : null, comment }, conn);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return getDeliveryState(userId, projectId);
}

async function isG3Approved(userId, projectId) {
  const state = await getDeliveryState(userId, projectId);
  return state.g3.approved;
}

/** 导出包门禁：项目存在交付版本时，必须 G3 通过才允许导出 */
async function assertExportAllowed(userId, projectId) {
  const state = await getDeliveryState(userId, projectId);
  if (state.versions.length > 0 && !state.g3.approved) {
    throw bad('G3_REQUIRED', '交付版本尚未通过 G3（最终审批），请先在项目页确认 G3 后再导出', {
      pendingDraftCount: state.g3.pendingDraftCount,
      versions: state.versions.length
    });
  }
  return state;
}

module.exports = { recordDeliverableVersion, getDeliveryState, approveG3, isG3Approved, assertExportAllowed };
