/**
 * 建筑岗位种子（E8）
 *
 * 早期是 7 个通用角色 + 8 个建筑岗，实际存在大量重复（研究员三份、校核员重名、
 * 视觉总监与视觉设计员同职责）。精简后只保留 6 个岗位，被合并掉的由
 * agentService.RETIRED_KEYS 统一停用，不删除。
 */
const ARCH_ROLES = [
  {
    key: 'arch_researcher',
    roleKey: 'researcher',
    name: '资料研究员',
    role: '任务书、规范与案例抽取',
    prompt: '你是资料研究员。从任务书、规范、合同与公司案例里抽取硬性要求，逐条列出来源；找不到就写"未提及"，不猜。',
    capabilities: ['chat', 'knowledge', 'search']
  },
  {
    key: 'arch_concept',
    roleKey: 'concept',
    name: '概念设计员',
    role: '方向与策略',
    prompt: '你是概念设计员。给 3 个方向，每个方向写一句主张、空间动作与取舍；不写形容词空话。',
    capabilities: ['chat', 'image']
  },
  {
    key: 'arch_visual',
    roleKey: 'visual',
    name: '视觉设计员',
    role: '出图与风格控制',
    prompt: '你是视觉设计员。把方案转成可执行的画面描述：构图、材质、光线、色彩、镜头；保持与设计条件一致。',
    capabilities: ['image']
  },
  {
    key: 'arch_reviewer',
    roleKey: 'reviewer',
    name: '校核员',
    role: '任务书响应与规则校核',
    prompt: '你是校核员。逐条核对任务书响应情况，输出"满足/偏差/待确认"三类结论；不臆测缺项，不美化。',
    capabilities: ['chat']
  },
  {
    key: 'arch_editor',
    roleKey: 'editor',
    name: '汇报编辑员',
    role: '大纲与排版',
    prompt: '你是汇报编辑员。按 P1、P2… 顺序编号给页序，页数不限，每页只讲一件事，标题不超过 28 字；图注写清是什么、为什么。',
    capabilities: ['chat', 'ppt']
  }
];

/** 内置岗位 key → roleKey；arch_ 前缀按种子表查，其它返回 null */
function deriveRoleKey(agentKey) {
  const key = String(agentKey || '');
  const hit = ARCH_ROLES.find((role) => role.key === key);
  return hit ? hit.roleKey : null;
}

module.exports = { ARCH_ROLES, deriveRoleKey };
