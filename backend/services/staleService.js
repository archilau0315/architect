/**
 * 上游变更（Brief 修订 / 方向重新生成或选定）后，标记项目下任务为 stale。
 * 仅标记，不覆盖任务状态/输出；由 B-04 任务重跑前人工确认或 B-07 投影展示。
 */
const db = require('../db');

async function markProjectTasksStale(userId, projectId, reason = 'upstream_changed') {
  if (!userId || !projectId) return 0;
  const [result] = await db.query(
    `UPDATE kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
        SET i.stale = 1
      WHERE i.user_id = ? AND b.user_id = ? AND b.project_id = ? AND i.stale = 0`,
    [userId, userId, projectId]
  );
  try {
    await db.query(
      'INSERT INTO kbit_audit_logs (user_id, project_id, actor_type, actor_id, action, target_type, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, projectId, 'user', userId, 'tasks.marked_stale', 'project', `上游变更标记任务 stale：${reason}`, JSON.stringify({ reason, affected: result.affectedRows })]
    );
  } catch { /* 审计失败不阻断 */ }
  return result.affectedRows;
}

module.exports = { markProjectTasksStale };
