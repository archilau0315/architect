/**
 * D-04 关键产物质量检查（可解释规则，不做黑盒评分）
 * - 任务运行：输出是否为空、技能规则是否通过、引用是否记录、是否产出交付物
 * - 项目交付：版本是否存在、G3 是否通过、manifest 是否含来源/模型调用
 */
const db = require('../db');
const skillService = require('./skillService');
const deliveryService = require('./deliveryService');

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function resultOf(checks) {
  return { checks, passed: !checks.some((check) => check.status === 'fail') };
}

async function checkTaskRun(userId, runId) {
  const [rows] = await db.query(
    `SELECT r.id, r.project_id, r.task_id, r.status AS run_status, r.output_json, r.error_code, r.error_message,
            i.title, i.kind
       FROM kbit_task_runs r
       JOIN kbit_brief_items i ON i.id = r.task_id
      WHERE r.id = ? AND r.user_id = ? LIMIT 1`,
    [runId, userId]
  );
  if (!rows[0]) throw Object.assign(new Error('任务运行不存在或无权访问'), { code: 'TASK_RUN_NOT_FOUND' });
  const run = rows[0];
  const output = parseJson(run.output_json, {}) || {};
  const text = String(output.text || output.html || output.fileUrl || '').trim();
  const checks = [];
  checks.push(text
    ? { key: 'output', status: 'pass', message: '有输出内容' }
    : { key: 'output', status: 'fail', message: '输出为空' });

  let skills = [];
  try { skills = await skillService.listSkillsForTask(userId, { kind: run.kind }); } catch { skills = []; }
  if (skills.length === 0) {
    checks.push({ key: 'skills', status: 'warn', message: '未命中可校验技能' });
  } else {
    const failed = [];
    for (const skill of skills) {
      const rules = skillService.validateRules(skill.rules, text);
      rules.filter((r) => !r.ok).forEach((r) => failed.push(`${skill.name}：${r.message}`));
    }
    checks.push(failed.length === 0
      ? { key: 'skills', status: 'pass', message: `命中 ${skills.length} 个技能，规则通过` }
      : { key: 'skills', status: 'fail', message: failed.join('；').slice(0, 500) });
  }

  const citationCount = Array.isArray(output.citations) ? output.citations.length : 0;
  checks.push(citationCount > 0
    ? { key: 'citations', status: 'pass', message: `记录 ${citationCount} 条知识引用` }
    : { key: 'citations', status: 'warn', message: '未记录知识引用（可能未使用知识库）' });

  const [deliverables] = await db.query('SELECT id FROM kbit_deliverables WHERE user_id = ? AND item_id = ? LIMIT 10', [userId, run.task_id]);
  checks.push(deliverables.length > 0
    ? { key: 'deliverables', status: 'pass', message: `已生成 ${deliverables.length} 个交付物` }
    : { key: 'deliverables', status: 'warn', message: '尚未生成交付物' });

  return { runId: Number(run.id), taskId: Number(run.task_id), projectId: run.project_id ? Number(run.project_id) : null, checkedAt: new Date(), ...resultOf(checks) };
}

async function checkProjectDelivery(userId, projectId) {
  const state = await deliveryService.getDeliveryState(userId, projectId);
  const checks = [];
  checks.push(state.versions.length > 0
    ? { key: 'versions', status: 'pass', message: `有 ${state.versions.length} 个交付版本` }
    : { key: 'versions', status: 'warn', message: '还没有交付版本' });
  if (state.versions.length > 0) {
    checks.push(state.g3.approved
      ? { key: 'g3', status: 'pass', message: 'G3 已通过' }
      : { key: 'g3', status: 'fail', message: `仍有 ${state.g3.pendingDraftCount} 个草稿版本未通过 G3` });
    const withSource = state.versions.filter((v) => v.manifest?.knowledgeSourceCount > 0).length;
    const withModel = state.versions.filter((v) => v.manifest?.modelCallCount > 0).length;
    checks.push(withSource > 0
      ? { key: 'manifest_sources', status: 'pass', message: `${withSource} 个版本含知识来源清单` }
      : { key: 'manifest_sources', status: 'warn', message: 'manifest 未记录知识来源' });
    checks.push(withModel > 0
      ? { key: 'manifest_models', status: 'pass', message: `${withModel} 个版本含模型调用记录` }
      : { key: 'manifest_models', status: 'warn', message: 'manifest 未记录模型调用' });
  }
  return { projectId: Number(projectId), checkedAt: new Date(), ...resultOf(checks) };
}

module.exports = { checkTaskRun, checkProjectDelivery };
