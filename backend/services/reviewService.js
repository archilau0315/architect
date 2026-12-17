/**
 * D-04 审核工作台
 * - 审核队列：待审核任务项、待处理审核记录、草稿交付版本
 * - 决策：任务项通过/退回（写回任务状态）
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

async function listReviewQueue(userId, projectId = null) {
  const useRbac = flags.isEnabled('RBAC');
  let taskSql;
  const params = [];
  if (useRbac) {
    taskSql = `SELECT i.id, i.title, i.status, i.review_status, i.kind, b.id AS brief_id, b.project_id, b.title AS plan_title, i.updated_at, i.user_id AS submitter_id, b.user_id AS brief_owner_id
                 FROM kbit_brief_items i
                 JOIN kbit_briefs b ON b.id = i.brief_id
                 JOIN kbit_project_members m ON m.project_id = b.project_id AND m.user_id = ?
                WHERE i.status = 'review'`;
    params.push(String(userId));
  } else {
    taskSql = `SELECT i.id, i.title, i.status, i.review_status, i.kind, b.id AS brief_id, b.project_id, b.title AS plan_title, i.updated_at, i.user_id AS submitter_id, b.user_id AS brief_owner_id
                 FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
                WHERE i.user_id = ? AND i.status = 'review'`;
    params.push(userId);
  }
  if (projectId) { taskSql += ' AND b.project_id = ?'; params.push(projectId); }
  taskSql += ' ORDER BY i.id DESC LIMIT 100';
  const [tasks] = await db.query(taskSql, params);
  const submitterIds = [...new Set(tasks.map((row) => Number(row.submitter_id)).filter((id) => Number.isInteger(id) && id > 0))];
  let submitterRows = [];
  if (submitterIds.length > 0) {
    [submitterRows] = await db.query('SELECT id, email, nickname FROM kbit_users WHERE id IN (?)', [submitterIds]);
  }
  const submitterMap = new Map(submitterRows.map((u) => [String(u.id), u]));

  const reviewParams = [];
  let reviewSql;
  if (useRbac) {
    reviewSql = "SELECT r.id, r.project_id, r.gate, r.target_type, r.target_id, r.target_version, r.status, r.comment, r.created_at, r.decided_at, r.reviewer, sv.skill_id FROM kbit_reviews r JOIN kbit_project_members m ON m.project_id = r.project_id AND m.user_id = ? LEFT JOIN kbit_skill_versions sv ON r.target_type = 'skill_version' AND sv.id = r.target_id AND sv.user_id = r.user_id WHERE r.status IN ('pending','returned')";
    reviewParams.push(String(userId));
  } else {
    reviewSql = "SELECT r.id, r.project_id, r.gate, r.target_type, r.target_id, r.target_version, r.status, r.comment, r.created_at, r.decided_at, r.reviewer, sv.skill_id FROM kbit_reviews r LEFT JOIN kbit_skill_versions sv ON r.target_type = 'skill_version' AND sv.id = r.target_id AND sv.user_id = r.user_id WHERE r.user_id = ? AND r.status IN ('pending','returned')";
    reviewParams.push(userId);
  }
  if (projectId) { reviewSql += ' AND r.project_id = ?'; reviewParams.push(projectId); }
  reviewSql += ' ORDER BY r.id DESC LIMIT 100';
  const [reviews] = await db.query(reviewSql, reviewParams);

  const draftParams = [];
  let draftSql;
  if (useRbac) {
    draftSql = "SELECT d.id, d.project_id, d.title, d.formats_json, d.version, d.file_url, d.created_at FROM kbit_deliverable_versions d JOIN kbit_project_members m ON m.project_id = d.project_id AND m.user_id = ? WHERE d.status = 'draft'";
    draftParams.push(String(userId));
  } else {
    draftSql = "SELECT id, project_id, title, formats_json, version, file_url, created_at FROM kbit_deliverable_versions WHERE user_id = ? AND status = 'draft'";
    draftParams.push(userId);
  }
  if (projectId) {
    draftSql += useRbac ? ' AND d.project_id = ?' : ' AND project_id = ?';
    draftParams.push(projectId);
  }
  draftSql += ' ORDER BY ' + (useRbac ? 'd.id' : 'id') + ' DESC LIMIT 100';
  const [drafts] = await db.query(draftSql, draftParams);

  return {
    tasks: tasks.map((row) => ({ id: Number(row.id), briefId: Number(row.brief_id), title: row.title, status: row.status, reviewStatus: row.review_status, kind: row.kind, projectId: Number(row.project_id), planTitle: row.plan_title, submitterId: String(row.submitter_id), submitter: submitterMap.get(String(row.submitter_id))?.nickname || submitterMap.get(String(row.submitter_id))?.email || String(row.submitter_id) })),
    reviews: reviews.map((row) => ({ id: Number(row.id), projectId: row.project_id ? Number(row.project_id) : null, gate: row.gate, targetType: row.target_type, targetId: Number(row.target_id), targetVersion: row.target_version ? Number(row.target_version) : null, status: row.status, comment: row.comment || '', reviewer: row.reviewer || null, skillId: row.skill_id ? Number(row.skill_id) : null })),
    draftDeliverables: drafts.map((row) => ({ id: Number(row.id), projectId: Number(row.project_id), title: row.title, formats: parseJson(row.formats_json, []), version: Number(row.version), fileUrl: row.file_url || null }))
  };
}

async function decideTaskItem(userId, itemId, { decision = 'approve', comment = '' } = {}) {
  const safe = ['approve', 'reject'].includes(decision) ? decision : null;
  if (!safe) throw bad('VALIDATION_FAILED', 'decision 必须是 approve / reject');
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = await db.query(
    `SELECT i.id, i.user_id, i.feedback_json, b.user_id AS brief_user_id, b.project_id
       FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE i.id = ? LIMIT 1`,
    [itemId]
  );
  if (!rows[0]) throw bad('ITEM_NOT_FOUND', '任务项不存在或无权访问');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(rows[0].project_id));
    if (!['owner', 'reviewer'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner 或 reviewer 可以审核');
    if (String(rows[0].user_id) === String(userId) || String(rows[0].brief_user_id) === String(userId)) {
      throw bad('SELF_REVIEW_FORBIDDEN', '提交人不能审批自己的提交');
    }
  } else if (String(rows[0].user_id) !== String(userId)) {
    throw bad('ITEM_NOT_FOUND', '任务项不存在或无权访问');
  }
  const status = safe === 'approve' ? 'done' : 'todo';
  const reviewStatus = safe === 'approve' ? 'passed' : 'rejected';
  const where = useRbac ? 'id = ?' : 'id = ? AND user_id = ?';
  const updateParams = [status, reviewStatus, itemId];
  if (!useRbac) updateParams.push(userId);
  await db.query(`UPDATE kbit_brief_items SET status = ?, review_status = ?, stale = 0 WHERE ${where}`, updateParams);
  const text = String(comment || '').trim().slice(0, 1000);
  if (text) {
    const list = parseJson(rows[0].feedback_json, []);
    const next = [...(Array.isArray(list) ? list : []), { verdict: safe === 'approve' ? 'approve' : 'reject', comment: text, source: 'review_workbench', createdAt: new Date().toISOString() }].slice(-20);
    const feedbackParams = [JSON.stringify(next), itemId];
    if (!useRbac) feedbackParams.push(userId);
    await db.query(`UPDATE kbit_brief_items SET feedback_json = ? WHERE ${where}`, feedbackParams);
  }
  return { id: Number(itemId), status, reviewStatus };
}

module.exports = { listReviewQueue, decideTaskItem };
