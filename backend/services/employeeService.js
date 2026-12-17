/**
 * D-01 数字员工契约（受约束的执行配置）
 * - 5 类建筑阶段员工：研究员 / 概念策略师 / 视觉设计员 / 汇报编辑员 / 校核员
 * - 只声明可用工具与可用技能范围；实际执行时由 D-02 统一任务协议强制校验
 * - 员工之间不允许直接调用（不存在 employee.call 工具）
 */
const TOOL_CATALOG = ['chat', 'image', 'video', 'knowledge.search', 'skill.apply', 'ppt', 'html'];
const CHAT_PROVIDERS = ['agnes', 'openai', 'openrouter', 'google', 'anthropic', 'deepseek', 'moonshot', 'zhipu', 'siliconflow', 'local'];
const MEDIA_PROVIDERS = [...CHAT_PROVIDERS, 'pollinations'];

const EMPLOYEES = [
  {
    key: 'researcher',
    name: '研究员',
    agentKey: 'researcher',
    roleKey: 'research',
    description: '查阅项目资料与先例，整理证据、引用与待确认项。',
    triggerKinds: ['research', 'site', 'materials'],
    allowedTools: ['chat', 'knowledge.search', 'skill.apply'],
    allowedSkillRoles: ['research', 'strategist', 'researcher'],
    allowedProviders: CHAT_PROVIDERS
  },
  {
    key: 'strategist',
    name: '概念策略师',
    agentKey: 'strategist',
    roleKey: 'strategist',
    description: '把 Brief 与场地条件转化为概念方向、空间策略与取舍。',
    triggerKinds: ['program', 'strategy', 'plan'],
    allowedTools: ['chat', 'knowledge.search', 'skill.apply', 'image'],
    allowedSkillRoles: ['strategist', 'layout'],
    allowedProviders: CHAT_PROVIDERS
  },
  {
    key: 'visual',
    name: '视觉设计员',
    agentKey: 'visual',
    roleKey: 'visual',
    description: '输出效果图、材质/光线方向与视觉参考；外部生成需先获得同意。',
    triggerKinds: ['visual', 'page'],
    allowedTools: ['chat', 'knowledge.search', 'skill.apply', 'image', 'video'],
    allowedSkillRoles: ['visual', 'layout', 'storyboard'],
    allowedProviders: MEDIA_PROVIDERS
  },
  {
    key: 'layout',
    name: '汇报编辑员',
    agentKey: 'layout',
    roleKey: 'layout',
    description: '组织叙事与页面结构，生成 PPTX/HTML 汇报文件。',
    triggerKinds: ['slides', 'outline', 'page'],
    allowedTools: ['chat', 'knowledge.search', 'skill.apply', 'image', 'ppt', 'html'],
    allowedSkillRoles: ['layout', 'storyboard', 'visual'],
    allowedProviders: MEDIA_PROVIDERS
  },
  {
    key: 'reviewer',
    name: '校核员',
    agentKey: 'reviewer',
    roleKey: 'review',
    description: '按任务书与规则核对面积、退界、响应与交付完整性，给出偏差与待确认。',
    triggerKinds: ['review', 'drawings'],
    allowedTools: ['chat', 'knowledge.search', 'skill.apply'],
    allowedSkillRoles: ['review', 'strategist', 'reviewer'],
    allowedProviders: CHAT_PROVIDERS
  }
];

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function publicEmployee(employee) {
  return {
    ...employee,
    allowedTools: [...employee.allowedTools],
    allowedSkillRoles: [...employee.allowedSkillRoles],
    allowedProviders: [...(employee.allowedProviders || [])],
    triggerKinds: [...employee.triggerKinds],
    canCallPeers: false
  };
}

function listEmployees() {
  return EMPLOYEES.map(publicEmployee);
}

function getEmployee(key) {
  const found = EMPLOYEES.find((item) => item.key === key);
  if (!found) throw bad('EMPLOYEE_NOT_FOUND', '数字员工不存在');
  return publicEmployee(found);
}

function findEmployee(key) {
  return EMPLOYEES.find((item) => item.key === key) || null;
}

function assertToolAllowed(employeeKey, tool) {
  const employee = findEmployee(employeeKey);
  if (!employee) throw bad('EMPLOYEE_NOT_FOUND', '数字员工不存在');
  if (!TOOL_CATALOG.includes(tool) || !employee.allowedTools.includes(tool)) {
    throw bad('EMPLOYEE_TOOL_FORBIDDEN', `员工「${employee.name}」无权调用工具：${tool}`, { employeeKey, tool });
  }
  return true;
}

function assertProviderAllowed(employeeKey, providerKey) {
  const employee = findEmployee(employeeKey);
  if (!employee) throw bad('EMPLOYEE_NOT_FOUND', '数字员工不存在');
  const key = String(providerKey || '').trim();
  if (!key) throw bad('EMPLOYEE_PROVIDER_FORBIDDEN', `员工「${employee.name}」未指定可用厂商`, { employeeKey, providerKey: null });
  if (!(employee.allowedProviders || []).includes(key)) {
    throw bad('EMPLOYEE_PROVIDER_FORBIDDEN', `员工「${employee.name}」无权使用厂商：${key}`, { employeeKey, providerKey: key });
  }
  return true;
}

function isSkillAllowed(employeeKey, skill = {}) {
  const employee = findEmployee(employeeKey);
  if (!employee) return false;
  const role = skill.roleKey || skill.role_key || null;
  const trigger = skill.triggerKind || skill.trigger_kind || null;
  return Boolean((role && employee.allowedSkillRoles.includes(role)) || (trigger && employee.triggerKinds.includes(trigger)));
}

function assertSkillAllowed(employeeKey, skill = {}) {
  if (!isSkillAllowed(employeeKey, skill)) {
    const employee = findEmployee(employeeKey);
    throw bad('EMPLOYEE_SKILL_FORBIDDEN', `员工「${employee?.name || employeeKey}」无权使用该技能`, { employeeKey, roleKey: skill.roleKey || skill.role_key || null, triggerKind: skill.triggerKind || skill.trigger_kind || null });
  }
  return true;
}

function assertEmployeeTaskKind(employeeKey, kind) {
  const employee = findEmployee(employeeKey);
  if (!employee) throw bad('EMPLOYEE_NOT_FOUND', '数字员工不存在');
  if (!employee.triggerKinds.includes(kind)) {
    throw bad('EMPLOYEE_TASK_FORBIDDEN', `员工「${employee.name}」不负责任务类型：${kind}`, { employeeKey, kind });
  }
  return true;
}

module.exports = { TOOL_CATALOG, listEmployees, getEmployee, findEmployee, assertToolAllowed, assertProviderAllowed, isSkillAllowed, assertSkillAllowed, assertEmployeeTaskKind };
