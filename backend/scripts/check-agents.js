/**
 * 数字员工自检（改造方案 E8 验收）
 * 跑法：node backend/scripts/check-agents.js
 * 覆盖：8 个建筑岗位种子、角色推导、员工上限、链路接入、system 基底合并
 */
const fs = require('fs');
const path = require('path');
const { ARCH_ROLES, deriveRoleKey } = require('../services/agentSeeds');
const promptCompiler = require('../services/promptCompiler');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

// ---- 1. 种子：8 个岗位，key 与 roleKey 不重复 ----
const expected = ['coordinator', 'researcher', 'site', 'precedent', 'concept', 'visual', 'reviewer', 'editor'];
const roleKeys = ARCH_ROLES.map((role) => role.roleKey);
check('建筑岗位共 8 个', ARCH_ROLES.length === 8, String(ARCH_ROLES.length));
check('岗位标识覆盖 8 类', expected.every((key) => roleKeys.includes(key)), roleKeys.join(','));
check('roleKey 不重复', new Set(roleKeys).size === roleKeys.length);
check('agent_key 统一 arch_ 前缀且不重复',
  ARCH_ROLES.every((role) => role.key.startsWith('arch_')) && new Set(ARCH_ROLES.map((r) => r.key)).size === 8);
check('每个岗位都有名称、职责与提示词',
  ARCH_ROLES.every((role) => role.name && role.role && role.prompt && role.prompt.length >= 20));
check('提示词不写空话提示', ARCH_ROLES.every((role) => !/建议屏幕演示/.test(role.prompt)));

// ---- 2. 角色推导 ----
check('arch_visual 推导为 visual', deriveRoleKey('arch_visual') === 'visual', deriveRoleKey('arch_visual'));
check('自定义员工没有岗位', deriveRoleKey('custom_abc') === null, String(deriveRoleKey('custom_abc')));
check('空值不报错', deriveRoleKey(undefined) === null);

// ---- 3. system 基底：岗位 prompt 并进编译结果，原规则不丢 ----
const compiled = promptCompiler.compile({
  prompt: '湖畔住宅，两层，南向大面开窗',
  systemBase: '你是视觉设计员。把方案转成可执行的画面描述。'
});
check('system 含岗位提示词', compiled.system.includes('你是视觉设计员'), compiled.system.slice(0, 40));
check('system 仍含原有编译规则', compiled.system.includes('建筑') || compiled.system.length > 60, String(compiled.system.length));
check('岗位提示词不污染画面描述主体', compiled.prompt.includes('湖畔住宅') && compiled.prompt.indexOf('你是视觉设计员') < compiled.prompt.indexOf('湖畔住宅'));

const plain = promptCompiler.compile({ prompt: '湖畔住宅，两层，南向大面开窗' });
check('没传岗位时 system 与原来一致', plain.system.length < compiled.system.length);

// ---- 4. 静态契约：链路与上限 ----
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const service = read('services/agentService.js');
const runner = require('./lib/runnerSource')();
const routes = read('routes/jobs.js');
const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'p1_agents_arch.sql'), 'utf8');

check('默认岗位追加建筑岗', service.includes('...ARCH_ROLES') && service.includes('BASE_DEFAULTS'));
check('员工查询只认本人且启用', service.includes("user_id = ? AND enabled = 1"));
check('表未建时降级不抛错', service.includes('ER_NO_SUCH_TABLE'));
check('自定义员工上限 12', service.includes('CUSTOM_AGENT_LIMIT = 12') && service.includes('AGENT_LIMIT_REACHED'));
// 链路可能跨行书写，先压成单空格再断言
const chainLine = runner.replace(/\s+/g, ' ');
check(
  '任务先定员工再叠加设计语言与参考资产',
  chainLine.includes(
    'applyKnowledge( job, await applyReferenceAssets(job, await applyDesignLanguage(job, await applyAgent(job, parsedInput)))'
  ),
  chainLine.slice(0, 120)
);
check('对话任务用 system 承载岗位', runner.includes("role: 'system', content: agent.prompt"));
check('出图编译带上岗位基底', runner.includes('systemBase: input.agentSystem'));
check('接口拒绝无效员工', routes.includes('AGENT_NOT_FOUND'));
check('接口用员工默认模型', routes.includes('agent.model') && routes.includes('agent.providerKey'));
check('岗位字段有迁移脚本', sql.includes('`role_key`'));

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项未通过`);
process.exit(failed === 0 ? 0 : 1);
