#!/usr/bin/env node
/**
 * Stage D-01 测试：数字员工目录/契约、工具与技能白名单、任务类型限制、员工默认角色
 * 用法：node tools/stage-d-employee-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_EMPLOYEES = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const employees = require('../backend/services/employeeService');
const agentService = require('../backend/services/agentService');
const USER = 'stage-d-employee-user';

(async () => {
  try {
    await db.query('DELETE FROM kbit_agents WHERE user_id = ?', [USER]);
    const list = employees.listEmployees();
    check('员工目录 5 类', list.length === 5);
    check('五类员工齐全', ['researcher', 'strategist', 'visual', 'layout', 'reviewer'].every((key) => list.some((e) => e.key === key)));
    check('每类员工声明工具/技能范围', list.every((e) => e.allowedTools.length > 0 && e.allowedSkillRoles.length > 0 && e.triggerKinds.length > 0));
    check('员工之间不允许直接调用', list.every((e) => e.canCallPeers === false) && !list.some((e) => e.allowedTools.includes('employee.call')));
    check('员工允许的工具均在工具目录中', list.every((e) => e.allowedTools.every((tool) => employees.TOOL_CATALOG.includes(tool))));

    employees.assertToolAllowed('researcher', 'knowledge.search');
    employees.assertSkillAllowed('researcher', { roleKey: 'strategist' });
    check('允许范围内的工具/技能通过', true);
    let toolDenied = null;
    try { employees.assertToolAllowed('reviewer', 'image'); } catch (err) { toolDenied = err; }
    check('越权工具被拒绝（校核员不可生图）', toolDenied?.code === 'EMPLOYEE_TOOL_FORBIDDEN');
    let skillDenied = null;
    try { employees.assertSkillAllowed('reviewer', { roleKey: 'visual' }); } catch (err) { skillDenied = err; }
    check('越权技能被拒绝（校核员不可用视觉技能）', skillDenied?.code === 'EMPLOYEE_SKILL_FORBIDDEN');
    employees.assertProviderAllowed('reviewer', 'openrouter');
    let providerDenied = null;
    try { employees.assertProviderAllowed('reviewer', 'pollinations'); } catch (err) { providerDenied = err; }
    check('越权厂商被拒绝（校核员不可用 pollinations）', providerDenied?.code === 'EMPLOYEE_PROVIDER_FORBIDDEN');
    check('员工声明允许厂商', list.every((e) => Array.isArray(e.allowedProviders) && e.allowedProviders.length > 0));
    employees.assertEmployeeTaskKind('researcher', 'site');
    let kindDenied = null;
    try { employees.assertEmployeeTaskKind('visual', 'review'); } catch (err) { kindDenied = err; }
    check('越权任务类型被拒绝', kindDenied?.code === 'EMPLOYEE_TASK_FORBIDDEN');
    const detail = employees.getEmployee('layout');
    check('员工详情可查询', detail.name === '汇报编辑员' && detail.agentKey === 'layout');

    await agentService.listAgents(USER);
    const [rows] = await db.query("SELECT agent_key FROM kbit_agents WHERE user_id = ?", [USER]);
    check('员工默认角色包含校核员', rows.some((r) => r.agent_key === 'reviewer'));
    await db.query('DELETE FROM kbit_agents WHERE user_id = ?', [USER]);
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await db.query('DELETE FROM kbit_agents WHERE user_id = ?', [USER]); } catch {}
  }
  console.log(`\nStage D-01（数字员工契约）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
