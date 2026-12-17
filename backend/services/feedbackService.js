/**
 * D-03 人工反馈与任务回写
 * - 反馈绑定 task_run / direction，写入 kbit_task_feedback
 * - 同时把最新反馈追加到 kbit_brief_items.feedback_json（任务回写）
 */
const db = require('../db');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}
function mapFeedback(row) {
  return {
    id: Number(row.id),
    taskId: row.task_id ? Number(row.task_id) : null,
    taskRunId: row.task_run_id ? Number(row.task_run_id) : null,
    directionId: row.direction_id ? Number(row.direction_id) : null,
    verdict: row.verdict,
    comment: row.comment || '',
    createdAt: row.created_at
  };
}

async function addFeedback(userId, runId, { verdict = 'note', comment = '' } = {}) {
  const safeVerdict = ['note', 'approve', 'reject'].includes(verdict) ? verdict : null;
  if (!safeVerdict) throw bad('VALIDATION_FAILED', '反馈结论必须是 note / approve / reject');
  const text = String(comment || '').trim().slice(0, 2000);
  const [runs] = await db.query('SELECT id, project_id, task_id, direction_id FROM kbit_task_runs WHERE id = ? AND user_id = ? LIMIT 1', [runId, userId]);
  if (!runs[0]) throw bad('TASK_RUN_NOT_FOUND', '任务运行不存在或无权访问');
  const run = runs[0];
  const [result] = await db.query(
    'INSERT INTO kbit_task_feedback (user_id, project_id, task_id, task_run_id, direction_id, verdict, comment) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [userId, run.project_id || null, run.task_id || null, run.id, run.direction_id || null, safeVerdict, text]
  );
  const [rows] = await db.query('SELECT * FROM kbit_task_feedback WHERE id = ? LIMIT 1', [result.insertId]);
  const feedback = mapFeedback(rows[0]);
  if (run.task_id) {
    const [items] = await db.query('SELECT feedback_json FROM kbit_brief_items WHERE id = ? AND user_id = ? LIMIT 1', [run.task_id, userId]);
    const list = parseJson(items[0]?.feedback_json, []);
    const next = [...(Array.isArray(list) ? list : []), { id: feedback.id, taskRunId: feedback.taskRunId, directionId: feedback.directionId, verdict: feedback.verdict, comment: feedback.comment, createdAt: feedback.createdAt }].slice(-20);
    await db.query('UPDATE kbit_brief_items SET feedback_json = ? WHERE id = ? AND user_id = ?', [JSON.stringify(next), run.task_id, userId]);
  }
  return feedback;
}

async function listFeedback(userId, taskId) {
  const [rows] = await db.query('SELECT * FROM kbit_task_feedback WHERE user_id = ? AND task_id = ? ORDER BY id DESC LIMIT 100', [userId, taskId]);
  return rows.map(mapFeedback);
}

module.exports = { addFeedback, listFeedback };
