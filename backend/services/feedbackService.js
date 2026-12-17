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
  let canvas = null;
  try { canvas = await writeFeedbackCard(userId, run.project_id, feedback); } catch { canvas = null; }
  return { ...feedback, canvas };
}

function feedbackLabel(verdict) {
  return verdict === 'approve' ? '认可' : verdict === 'reject' ? '退回' : '备注';
}

/** 把反馈写入项目最近的画布文档，生成一张反馈卡（无画布则跳过） */
async function writeFeedbackCard(userId, projectId, feedback) {
  if (!projectId) return null;
  const [docs] = await db.query(
    'SELECT id, snapshot_json FROM kbit_studio_documents WHERE user_id = ? AND project_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1',
    [userId, projectId]
  );
  if (!docs[0]) return null;
  let snapshot;
  try { snapshot = JSON.parse(docs[0].snapshot_json); } catch { return null; }
  const store = snapshot?.editor?.document?.store;
  if (!store || typeof store !== 'object') return null;
  const template = Object.values(store).find((record) => record && record.typeName === 'shape' && record.type === 'studio-card');
  const stamp = Date.now().toString(36);
  const shapeId = `shape:fb${stamp}${Math.random().toString(36).slice(2, 6)}`;
  const size = template?.props || { w: 380, h: 260 };
  const label = feedbackLabel(feedback.verdict);
  const shape = {
    x: (Number(template?.x) || 0) + 40,
    y: (Number(template?.y) || 0) + 40,
    rotation: 0,
    isLocked: false,
    opacity: 1,
    meta: {
      feedback: {
        id: feedback.id,
        taskId: feedback.taskId,
        taskRunId: feedback.taskRunId,
        directionId: feedback.directionId,
        verdict: feedback.verdict
      }
    },
    id: shapeId,
    type: 'studio-card',
    props: {
      w: Math.min(Number(size.w) || 380, 420),
      h: 260,
      kind: 'chat',
      title: `反馈 · ${label}`,
      prompt: feedback.comment || '',
      status: 'succeeded',
      text: `[${label}]${feedback.comment ? ` ${feedback.comment}` : ''}`,
      imagesJson: '[]',
      videoUrl: '',
      fileUrl: '',
      jobId: '',
      error: ''
    },
    parentId: template?.parentId || 'page:page',
    index: `a${stamp}`,
    typeName: 'shape'
  };
  store[shapeId] = shape;
  await db.query('UPDATE kbit_studio_documents SET snapshot_json = ?, version = version + 1 WHERE id = ? AND user_id = ?', [JSON.stringify(snapshot), docs[0].id, userId]);
  return { documentId: Number(docs[0].id), shapeId };
}

async function listFeedback(userId, taskId) {
  const [rows] = await db.query('SELECT * FROM kbit_task_feedback WHERE user_id = ? AND task_id = ? ORDER BY id DESC LIMIT 100', [userId, taskId]);
  return rows.map(mapFeedback);
}

module.exports = { addFeedback, listFeedback };
