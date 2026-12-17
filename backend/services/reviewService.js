/**
 * D-04 审核工作台
 * - 审核队列：待审核任务项、待处理审核记录、草稿交付版本
 * - 决策：任务项通过/退回（写回任务状态）
 */
const db = require('../db');

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

async function listReviewQueue(userId, projectId = null) {
  const params = [userId];
  let taskSql = `SELECT i.id, i.title, i.status, i.review_status, i.kind, b.id AS brief_id, b.project_id, b.title AS plan_title, i.updated_at
                   FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
                  WHERE i.user_id = ? AND i.status = 'review'`;
  if (projectId) { taskSql += ' AND b.project_id = ?'; params.push(projectId); }
  taskSql += ' ORDER BY i.id DESC LIMIT 100';
  const [tasks] = await db.query(taskSql, params);

  const reviewParams = [userId];
  let reviewSql = "SELECT r.id, r.project_id, r.gate, r.target_type, r.target_id, r.target_version, r.status, r.comment, r.created_at, r.decided_at, sv.skill_id FROM kbit_reviews r LEFT JOIN kbit_skill_versions sv ON r.target_type = 'skill_version' AND sv.id = r.target_id AND sv.user_id = r.user_id WHERE r.user_id = ? AND r.status IN ('pending','returned')";
  if (projectId) { reviewSql += ' AND project_id = ?'; reviewParams.push(projectId); }
  reviewSql += ' ORDER BY id DESC LIMIT 100';
  const [reviews] = await db.query(reviewSql, reviewParams);

  const draftParams = [userId];
  let draftSql = "SELECT id, project_id, title, formats_json, version, file_url, created_at FROM kbit_deliverable_versions WHERE user_id = ? AND status = 'draft'";
  if (projectId) { draftSql += ' AND project_id = ?'; draftParams.push(projectId); }
  draftSql += ' ORDER BY id DESC LIMIT 100';
  const [drafts] = await db.query(draftSql, draftParams);

  return {
    tasks: tasks.map((row) => ({ id: Number(row.id), briefId: Number(row.brief_id), title: row.title, status: row.status, reviewStatus: row.review_status, kind: row.kind, projectId: Number(row.project_id), planTitle: row.plan_title })),
    reviews: reviews.map((row) => ({ id: Number(row.id), projectId: row.project_id ? Number(row.project_id) : null, gate: row.gate, targetType: row.target_type, targetId: Number(row.target_id), targetVersion: row.target_version ? Number(row.target_version) : null, status: row.status, comment: row.comment || '', skillId: row.skill_id ? Number(row.skill_id) : null })),
    draftDeliverables: drafts.map((row) => ({ id: Number(row.id), projectId: Number(row.project_id), title: row.title, formats: parseJson(row.formats_json, []), version: Number(row.version), fileUrl: row.file_url || null }))
  };
}

async function decideTaskItem(userId, itemId, { decision = 'approve', comment = '' } = {}) {
  const safe = ['approve', 'reject'].includes(decision) ? decision : null;
  if (!safe) throw bad('VALIDATION_FAILED', 'decision 必须是 approve / reject');
  const [rows] = await db.query('SELECT id, feedback_json FROM kbit_brief_items WHERE id = ? AND user_id = ? LIMIT 1', [itemId, userId]);
  if (!rows[0]) throw bad('ITEM_NOT_FOUND', '任务项不存在或无权访问');
  const status = safe === 'approve' ? 'done' : 'todo';
  const reviewStatus = safe === 'approve' ? 'passed' : 'rejected';
  await db.query('UPDATE kbit_brief_items SET status = ?, review_status = ?, stale = 0 WHERE id = ? AND user_id = ?', [status, reviewStatus, itemId, userId]);
  const text = String(comment || '').trim().slice(0, 1000);
  if (text) {
    const list = parseJson(rows[0].feedback_json, []);
    const next = [...(Array.isArray(list) ? list : []), { verdict: safe === 'approve' ? 'approve' : 'reject', comment: text, source: 'review_workbench', createdAt: new Date().toISOString() }].slice(-20);
    await db.query('UPDATE kbit_brief_items SET feedback_json = ? WHERE id = ? AND user_id = ?', [JSON.stringify(next), itemId, userId]);
  }
  return { id: Number(itemId), status, reviewStatus };
}

module.exports = { listReviewQueue, decideTaskItem };
