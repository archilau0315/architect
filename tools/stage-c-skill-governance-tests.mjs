#!/usr/bin/env node
/**
 * Stage C-03 测试：技能版本、G4 审批、回滚、启停不涨版本
 * 用法：node tools/stage-c-skill-governance-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;
process.env.STUDIO_V2_SKILL_GOVERNANCE = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const skillService = require('../backend/services/skillService');
const governance = require('../backend/services/skillGovernanceService');
const USER = 'stagec-skill-governance-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_candidates WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const created = await skillService.createSkill(USER, { name: '治理测试技能', kind: 'style', content: '第一版内容：汇报版式必须有大纲页。' });
    const skillId = created.id;
    const skills1 = await skillService.listSkills(USER);
    const skill1 = skills1.find((s) => s.id === skillId);
    check('治理开启时新技能为草稿', Boolean(skill1) && skill1.status === 'draft' && skill1.version === 1);
    let versions = await governance.listVersions(USER, skillId);
    check('新建技能自动生成 v1 草稿版本', versions.length === 1 && versions[0].version === 1 && versions[0].status === 'draft');

    let blocked = null;
    try { await skillService.updateSkill(USER, skillId, { content: '绕过审核的修改' }); } catch (err) { blocked = err; }
    check('直接改技能内容被版本治理拦截', blocked?.code === 'SKILL_VERSION_REQUIRED');
    await skillService.updateSkill(USER, skillId, { enabled: false });
    const skillDisabled = (await skillService.listSkills(USER)).find((s) => s.id === skillId);
    check('启停仍可直接操作且不涨版本', skillDisabled.enabled === false && skillDisabled.version === 1);
    await skillService.updateSkill(USER, skillId, { enabled: true });

    const draft = await governance.createDraftVersion(USER, skillId, { content: '第二版内容：汇报版式必须包含设计说明与待确认事项。' });
    check('创建 v2 草稿不改变现用技能', draft.version === 2 && draft.status === 'draft');
    const liveBefore = (await skillService.listSkills(USER)).find((s) => s.id === skillId);
    check('审批前现用内容未变', liveBefore.content.includes('第一版内容') && liveBefore.version === 1);

    const approved = await governance.approveVersion(USER, draft.id, { comment: 'G4 人工审核通过' });
    const liveAfter = (await skillService.listSkills(USER)).find((s) => s.id === skillId);
    check('G4 审批后发布 v2', approved.status === 'published' && liveAfter.version === 2 && liveAfter.content.includes('第二版内容') && liveAfter.status === 'published');
    const [reviews] = await db.query("SELECT gate, status, target_id, target_version FROM kbit_reviews WHERE user_id = ? ORDER BY id ASC", [USER]);
    check('G4 审核记录 approved', reviews.length === 1 && reviews[0].gate === 'g4' && reviews[0].status === 'approved' && Number(reviews[0].target_id) === draft.id);
    versions = await governance.listVersions(USER, skillId);
    check('审批后只有目标版本 published，其余 archived', versions.find((v) => v.version === 2).status === 'published' && versions.find((v) => v.version === 1).status === 'archived');

    const rolled = await governance.rollbackVersion(USER, versions.find((v) => v.version === 1).id, '回滚到 v1');
    const liveRolled = (await skillService.listSkills(USER)).find((s) => s.id === skillId);
    check('回滚后现用技能恢复 v1 内容', rolled.version === 1 && liveRolled.version === 1 && liveRolled.content.includes('第一版内容'));
    const [audits] = await db.query("SELECT action FROM kbit_audit_logs WHERE user_id = ? AND target_type = 'skill' ORDER BY id ASC", [USER]);
    check('发布/回滚写入审计日志', audits.filter((a) => a.action === 'skill_version.approved').length === 1 && audits.filter((a) => a.action === 'skill_version.rollback').length === 1);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage C-03（技能版本与 G4）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
