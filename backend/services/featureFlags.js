/**
 * Studio 阶段 B 功能开关（默认全部关闭，关闭时旧路径保持可用）
 * 环境变量：STUDIO_V2_<NAME>=true|1|on
 */
const FLAG_ENV = {
  MIGRATION_V2: 'STUDIO_V2_MIGRATION',
  DESIGN_BRIEF: 'STUDIO_V2_DESIGN_BRIEF',
  DIRECTIONS: 'STUDIO_V2_DIRECTIONS',
  TASK_RUNS: 'STUDIO_V2_TASK_RUNS',
  EGRESS_GATEWAY: 'STUDIO_V2_EGRESS_GATEWAY',
  CANVAS_PROJECTION: 'STUDIO_V2_CANVAS_PROJECTION',
  DELIVERY_VERSIONS: 'STUDIO_V2_DELIVERY_VERSIONS',
  SOURCE_GRANTS: 'STUDIO_V2_SOURCE_GRANTS',
  SKILL_GOVERNANCE: 'STUDIO_V2_SKILL_GOVERNANCE',
  EMPLOYEES: 'STUDIO_V2_EMPLOYEES',
  RBAC: 'STUDIO_V2_RBAC'
};

const TRUTHY = new Set(['1', 'true', 'on', 'yes']);

function parseFlag(value) {
  return TRUTHY.has(String(value || '').trim().toLowerCase());
}

function isEnabled(name) {
  const envName = FLAG_ENV[name] || name;
  return parseFlag(process.env[envName]);
}

function snapshot() {
  const result = {};
  for (const key of Object.keys(FLAG_ENV)) result[key] = isEnabled(key);
  return result;
}

module.exports = { FLAG_ENV, parseFlag, isEnabled, snapshot };
