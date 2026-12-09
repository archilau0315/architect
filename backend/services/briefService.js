/**
 * 任务单：创建、读取、模板化拆解、任务项状态与审核
 * 说明：P2 第一阶段先做“拆解 + 看板 + 审核”，AI 执行放下一批。
 */
const db = require('../db');

const TEMPLATE = [
  { key: 'strategist', kind: 'research', title: '研究资料与约束', instruction: '梳理品牌、竞品与甲方资料，提炼 5 条可用结论。' },
  { key: 'strategist', kind: 'strategy', title: '策略主张', instruction: '给出定位、目标受众与三条品牌主张，每条不超过 20 字。' },
  { key: 'visual', kind: 'visual', title: '主视觉方向', instruction: '描述 3 张主视觉的画面方向：构图、材质、光线、色彩。' },
  { key: 'layout', kind: 'outline', title: '提案大纲', instruction: '给出 12 页提案的页序与每页一句话要点。' },
  { key: 'layout', kind: 'slides', title: '版式细化', instruction: '每页标题不超过 28 字，列出图表与配图建议。' },
  { key: 'frontend', kind: 'page', title: '落地页结构', instruction: '输出单文件 HTML 落地页的区块结构（首屏/卖点/案例/表单）。' },
  { key: 'strategist', kind: 'review', title: '审核与验收', instruction: '按验收标准逐项核对：品牌色、页数、字数、链接。' }
];

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function createBrief(userId, payload = {}) {
  const title = String(payload.title || '').trim().slice(0, 200);
  if (!title) throw Object.assign(new Error('请填写任务单标题'), { code: 'TITLE_REQUIRED' });

  const deliverables = Array.isArray(payload.deliverables) && payload.deliverables.length
    ? payload.deliverables
    : ['pptx', 'html'];

  const [result] = await db.query(
    `INSERT INTO kbit_briefs (user_id, project_id, title, raw_input, industry, deliverables_json, constraints_json, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [
      userId,
      payload.projectId || null,
      title,
      String(payload.rawInput || '').slice(0, 20000),
      String(payload.industry || '').slice(0, 64) || null,
      JSON.stringify(deliverables),
      JSON.stringify(Array.isArray(payload.constraints) ? payload.constraints : [])
    ]
  );
  return { id: Number(result.insertId) };
}

async function listBriefs(userId) {
  const [rows] = await db.query(
    `SELECT b.id, b.title, b.industry, b.status, b.deliverables_json, b.created_at,
            COUNT(i.id) AS item_count,
            SUM(CASE WHEN i.status = 'done' THEN 1 ELSE 0 END) AS done_count
       FROM kbit_briefs b
       LEFT JOIN kbit_brief_items i ON i.brief_id = b.id
      WHERE b.user_id = ?
      GROUP BY b.id
      ORDER BY b.created_at DESC
      LIMIT 100`,
    [userId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    title: row.title,
    industry: row.industry,
    status: row.status,
    deliverables: parseJson(row.deliverables_json, []),
    itemCount: Number(row.item_count) || 0,
    doneCount: Number(row.done_count) || 0,
    createdAt: row.created_at
  }));
}

async function getBrief(userId, briefId) {
  const [rows] = await db.query(
    'SELECT * FROM kbit_briefs WHERE id = ? AND user_id = ? LIMIT 1',
    [briefId, userId]
  );
  if (rows.length === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });

  const [items] = await db.query(
    `SELECT i.*, a.name AS agent_name, a.role AS agent_role
       FROM kbit_brief_items i
       LEFT JOIN kbit_agents a ON a.id = i.agent_id
      WHERE i.brief_id = ? AND i.user_id = ?
      ORDER BY i.seq ASC`,
    [briefId, userId]
  );

  const brief = rows[0];
  return {
    brief: {
      id: Number(brief.id),
      title: brief.title,
      rawInput: brief.raw_input,
      industry: brief.industry,
      status: brief.status,
      deliverables: parseJson(brief.deliverables_json, []),
      constraints: parseJson(brief.constraints_json, []),
      createdAt: brief.created_at
    },
    items: items.map((item) => ({
      id: Number(item.id),
      seq: Number(item.seq),
      kind: item.kind,
      title: item.title,
      instruction: item.instruction,
      agentId: item.agent_id ? Number(item.agent_id) : null,
      agentName: item.agent_name || null,
      agentRole: item.agent_role || null,
      status: item.status,
      reviewStatus: item.review_status,
      jobId: item.job_id,
      updatedAt: item.updated_at
    }))
  };
}

/** 模板化拆解：按角色分配任务；已有任务项时直接返回，避免重复拆 */
async function planBrief(userId, briefId) {
  const current = await getBrief(userId, briefId);
  if (current.items.length > 0) return current;

  const [agents] = await db.query(
    'SELECT id, agent_key FROM kbit_agents WHERE user_id = ? AND enabled = 1',
    [userId]
  );
  const byKey = new Map(agents.map((agent) => [agent.agent_key, Number(agent.id)]));

  const values = TEMPLATE.map((item, index) => [
    briefId,
    userId,
    index + 1,
    item.kind,
    item.title,
    item.instruction,
    byKey.get(item.key) || null,
    'todo',
    'none'
  ]);

  await db.query(
    `INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, agent_id, status, review_status)
     VALUES ?`,
    [values]
  );
  await db.query("UPDATE kbit_briefs SET status = 'planned' WHERE id = ? AND user_id = ?", [briefId, userId]);

  return getBrief(userId, briefId);
}

async function updateItem(userId, itemId, patch = {}) {
  const fields = [];
  const params = [];

  if (typeof patch.status === 'string') {
    const allowed = ['todo', 'running', 'review', 'done', 'failed'];
    if (!allowed.includes(patch.status)) throw Object.assign(new Error('状态不合法'), { code: 'INVALID_STATUS' });
    fields.push('status = ?');
    params.push(patch.status);
  }
  if (typeof patch.reviewStatus === 'string') {
    const allowed = ['none', 'passed', 'rejected'];
    if (!allowed.includes(patch.reviewStatus)) throw Object.assign(new Error('审核状态不合法'), { code: 'INVALID_REVIEW' });
    fields.push('review_status = ?');
    params.push(patch.reviewStatus);
  }
  if (fields.length === 0) throw Object.assign(new Error('没有可更新的字段'), { code: 'NOTHING_TO_UPDATE' });

  params.push(itemId, userId);
  const [result] = await db.query(
    `UPDATE kbit_brief_items SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  if (result.affectedRows === 0) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
}

async function deleteBrief(userId, briefId) {
  const [result] = await db.query('DELETE FROM kbit_briefs WHERE id = ? AND user_id = ?', [briefId, userId]);
  if (result.affectedRows === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
  await db.query('DELETE FROM kbit_brief_items WHERE brief_id = ? AND user_id = ?', [briefId, userId]);
}

module.exports = { createBrief, listBriefs, getBrief, planBrief, updateItem, deleteBrief };
