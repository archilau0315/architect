#!/usr/bin/env node
/**
 * Stage C-04 测试：首批 4 个可验证技能（匹配、规则校验、幂等默认技能）
 * 用法：node tools/stage-c-c04-skills-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
delete process.env.STUDIO_V2_SKILL_GOVERNANCE;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const skillService = require('../backend/services/skillService');
const USER = 'stagec-c04-skills-user';
const NAMES = ['设计说明结构', '方案汇报叙事', '公司版式与配色指南', '任务书响应校核清单'];

async function cleanup() {
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_candidates WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
}

async function matchesFor(kind, roleKey) {
  return (await skillService.listSkillsForTask(USER, { kind, roleKey })).map((s) => s.name);
}

(async () => {
  try {
    await cleanup();
    await skillService.ensureDefaults(USER);
    await skillService.ensureDefaults(USER);
    const skills = await skillService.listSkills(USER);
    check('缺省技能共 7 个（原有 3 + 首批 4）且幂等', skills.length === 7, `count=${skills.length}`);
    for (const name of NAMES) {
      const skill = skills.find((s) => s.name === name);
      check(`首批技能存在且可校验：${name}`, Boolean(skill) && skill.status === 'published' && Array.isArray(skill.rules) && skill.rules.length > 0);
    }
    check('设计说明结构匹配 plan/layout', (await matchesFor('plan', 'layout')).includes('设计说明结构'));
    check('方案汇报叙事匹配 slides/storyboard', (await matchesFor('slides', 'storyboard')).includes('方案汇报叙事'));
    check('公司版式与配色指南匹配 page/layout', (await matchesFor('page', 'layout')).includes('公司版式与配色指南'));
    check('任务书响应校核清单匹配 review/strategist', (await matchesFor('review', 'strategist')).includes('任务书响应校核清单'));

    const planText = `设计说明：项目概况、场地与限制、设计策略、空间与功能、材料与构造、可持续与合规、待确认事项。依据：任务书与规范；数据：用地 560 平方米；假设：层高 3.3 米。${'方案说明内容。'.repeat(30)}`;
    const plan = await skillService.applySkills(USER, { kind: 'plan', roleKey: 'layout', text: planText });
    const planResult = plan.results.find((r) => r.name === '设计说明结构');
    check('设计说明结构规则校验通过', planResult?.pass === true, JSON.stringify(planResult));

    const slides = await skillService.applySkills(USER, { kind: 'slides', roleKey: 'storyboard', text: '问题：场地高差。策略：错层。方案：两翼。证据：日照模拟。下一步：深化。决策请求：确认方向。' });
    check('方案汇报叙事规则校验通过', slides.results.find((r) => r.name === '方案汇报叙事')?.pass === true);

    const style = await skillService.applySkills(USER, { kind: 'page', roleKey: 'layout', text: '留白不低于 20%，主色 #1F3A5F，辅助色 #C8A96A。' });
    check('公司版式与配色指南规则校验通过', style.results.find((r) => r.name === '公司版式与配色指南')?.pass === true);

    const review = await skillService.applySkills(USER, { kind: 'review', roleKey: 'strategist', text: '任务书响应：面积满足；偏差：车位少 1 个；待确认：层高。' });
    check('任务书响应校核清单规则校验通过', review.results.find((r) => r.name === '任务书响应校核清单')?.pass === true);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage C-04（首批技能）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
