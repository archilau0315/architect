/**
 * airun · 任务状态机
 * 只负责读写任务行、取消/超时标记与权限判断，不含任何执行逻辑
 */
const db = require('../../db');
const flags = require('../featureFlags');
const rbac = require('../rbacService');

const MAX_ATTEMPTS = 3;
const cancels = new Set(); // jobId 已被用户取消或超时
const timeouts = new Set(); // jobId 被 watchdog 判定超时（便于区分 cancelled/failed）

function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

function jobProjectId(job) {
  try {
    const input = typeof job.input_json === 'string' ? JSON.parse(job.input_json || '{}') : (job.input_json || {});
    return input.projectId ? Number(input.projectId) : null;
  } catch { return null; }
}

async function canManageJob(userId, job) {
  if (String(job.user_id) === String(userId)) return true;
  if (!flags.isEnabled('RBAC')) return false;
  const projectId = jobProjectId(job);
  if (!projectId) return false;
  const role = await rbac.getRole(userId, projectId);
  return ['owner', 'editor'].includes(role);
}

async function updateJob(jobId, fields) {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const sql = `UPDATE kbit_jobs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE job_id = ?`;
  await db.query(sql, [...keys.map((k) => fields[k]), jobId]);
}

async function getJob(jobId) {
  const [rows] = await db.query('SELECT * FROM kbit_jobs WHERE job_id = ? LIMIT 1', [jobId]);
  return rows[0] || null;
}

module.exports = {
  MAX_ATTEMPTS,
  cancels,
  timeouts,
  parseJson,
  jobProjectId,
  canManageJob,
  updateJob,
  getJob
};
