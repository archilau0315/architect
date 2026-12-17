/**
 * D-02 统一任务协议辅助
 * - 将 job type 映射为员工工具
 * - 员工任务创建时校验工具/任务类型/技能角色白名单，并记录 tool_calls
 * - 任务结束时更新工具调用结果
 */
const db = require('../db');
const flags = require('./featureFlags');
const employeeService = require('./employeeService');

const TOOL_BY_JOB_TYPE = {
  chat: 'chat',
  image: 'image',
  video: 'video',
  ppt: 'ppt',
  html: 'html',
  knowledge_import: 'knowledge.import'
};

function toolForJobType(type) {
  return TOOL_BY_JOB_TYPE[type] || String(type || 'unknown');
}

/** 员工任务契约校验；非员工任务（无 employeeKey 或开关关闭）直接放行并返回 null */
function validateEmployeeTask({ type, input = {}, providerKey = null }) {
  if (!flags.isEnabled('EMPLOYEES') || !input.employeeKey) return null;
  const employeeKey = String(input.employeeKey);
  const tool = toolForJobType(type);
  employeeService.assertToolAllowed(employeeKey, tool);
  if (input.skillKind) employeeService.assertEmployeeTaskKind(employeeKey, String(input.skillKind));
  if (input.skillRole) employeeService.assertSkillAllowed(employeeKey, { roleKey: String(input.skillRole) });
  employeeService.assertProviderAllowed(employeeKey, providerKey || input.providerKey || null);
  const employee = employeeService.getEmployee(employeeKey);
  return { employeeKey, tool, employeeName: employee.name };
}

async function recordRequest({ userId, type, input = {}, jobId = null }) {
  if (!flags.isEnabled('EMPLOYEES') || !input.employeeKey) return null;
  const tool = toolForJobType(type);
  const [result] = await db.query(
    `INSERT INTO kbit_tool_calls (user_id, project_id, job_id, employee_key, tool, status, summary_json, started_at)
     VALUES (?, ?, ?, ?, ?, 'requested', ?, NOW())`,
    [userId, input.projectId || null, jobId, String(input.employeeKey), tool, JSON.stringify({ type, providerKey: input.providerKey || null, model: input.model || null, skillKind: input.skillKind || null, skillRole: input.skillRole || null })]
  );
  return Number(result.insertId);
}

async function recordRejected({ userId, type, input = {}, err }) {
  try {
    await db.query(
      `INSERT INTO kbit_tool_calls (user_id, project_id, job_id, employee_key, tool, status, summary_json, error_code, error_message, finished_at)
       VALUES (?, ?, NULL, ?, ?, 'rejected', ?, ?, ?, NOW())`,
      [
        userId, input.projectId || null, input.employeeKey ? String(input.employeeKey) : null, toolForJobType(type),
        JSON.stringify({ type }), err?.code || 'EMPLOYEE_TOOL_FORBIDDEN', String(err?.message || '').slice(0, 500)
      ]
    );
  } catch { /* 记录失败不阻断拒绝 */ }
}

async function finishToolCall(jobId) {
  try {
    const [rows] = await db.query('SELECT status, error_code, error_message FROM kbit_jobs WHERE job_id = ? LIMIT 1', [jobId]);
    if (!rows[0]) return;
    const job = rows[0];
    const status = ['succeeded', 'failed', 'cancelled'].includes(job.status) ? job.status : 'requested';
    if (status === 'requested') return;
    await db.query(
      "UPDATE kbit_tool_calls SET status = ?, finished_at = NOW(), error_code = ?, error_message = ? WHERE job_id = ? AND status IN ('requested','running')",
      [status, job.error_code || null, job.error_message ? String(job.error_message).slice(0, 500) : null, jobId]
    );
  } catch { /* 不阻断任务收尾 */ }
}

module.exports = { TOOL_BY_JOB_TYPE, toolForJobType, validateEmployeeTask, recordRequest, recordRejected, finishToolCall };
