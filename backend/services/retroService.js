/**
 * E-04 项目复盘：生成技能候选（不自动发布，走 C-03 候选 → 草稿 → G4）
 */
const db = require('../db');
const governance = require('./skillGovernanceService');
const deliveryService = require('./deliveryService');

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}

async function generateRetroCandidate(userId, projectId) {
  const [projects] = await db.query('SELECT id, name FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
  if (!projects[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  const project = projects[0];
  let delivery = null;
  try { delivery = await deliveryService.getDeliveryState(userId, projectId); } catch { delivery = null; }
  const [feedback] = await db.query('SELECT verdict, comment FROM kbit_task_feedback WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 10', [userId, projectId]);
  const metrics = await governance.listSkillMetrics(userId);
  const topSkills = metrics.slice().sort((a, b) => b.runCount - a.runCount).slice(0, 5);

  const lines = [
    `项目：${project.name}`,
    `交付版本：${delivery?.versions?.length || 0} 个；final ${delivery?.g3?.finalCount || 0} 个；G3 ${delivery?.g3?.approved ? '已通过' : '未通过'}。`,
    `人工反馈（最近 ${feedback.length} 条）：`,
    ...(feedback.length === 0 ? ['- 暂无反馈'] : feedback.map((f) => `- [${f.verdict}] ${f.comment || ''}`)),
    '技能使用情况（Top 5）：',
    ...(topSkills.length === 0 ? ['- 暂无技能使用记录'] : topSkills.map((s) => `- ${s.name}：运行 ${s.runCount} 次，通过 ${s.passRuns} 次`)),
    '复盘待确认：',
    '- 本次复盘形成的可复用经验是否进入技能库？',
    '- 需要甲方确认：交付范围、待确认事项与返工项。'
  ];
  return governance.createCandidate(userId, {
    projectId,
    name: `复盘候选 · ${project.name}`,
    kind: 'checklist',
    triggerKind: 'review',
    roleKey: 'layout',
    content: lines.join('\n'),
    rules: [{ type: 'contains', value: '待确认', message: '缺少待确认事项' }],
    sourceRefs: [{ type: 'project', id: Number(projectId), name: project.name }]
  });
}

module.exports = { generateRetroCandidate };
