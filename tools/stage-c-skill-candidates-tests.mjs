#!/usr/bin/env node
/**
 * Stage C-03 测试（候选）：候选创建/提交/批准转为草稿技能/拒绝；转为技能后仍需 G4 发布
 * 用法：node tools/stage-c-skill-candidates-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_SKILL_GOVERNANCE = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const governance = require('../backend/services/skillGovernanceService');
const skillService = require('../backend/services/skillService');
const USER = 'stagec-skill-candidate-user';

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
    const cand = await governance.createCandidate(USER, {
      name: '候选 · 汇报叙事', kind: 'style', content: '汇报叙事需先给结论，再给依据。',
      triggerKind: 'outline', roleKey: 'layout', sourceRefs: [{ type: 'source', id: 1, name: '测试资料' }]
    });
    check('创建技能候选（草稿）', cand.status === 'draft' && cand.skillType === 'style');
    const submitted = await governance.submitCandidate(USER, cand.id);
    check('提交候选进入待审核', submitted.status === 'in_review');

    const approved = await governance.reviewCandidate(USER, cand.id, { decision: 'approve', comment: '同意转技能草稿' });
    check('批准候选生成技能草稿', approved.candidate.status === 'published' && approved.skillId > 0);
    const skills = await skillService.listSkills(USER);
    const skill = skills.find((s) => s.id === approved.skillId);
    check('候选转出的技能为草稿且带 v1 版本', skill?.status === 'draft' && skill?.version === 1);
    const versions = await governance.listVersions(USER, approved.skillId);
    check('候选转出后仍需 G4 发布', versions.length === 1 && versions[0].status === 'draft');

    const rejectedCand = await governance.createCandidate(USER, { name: '候选 · 拒绝测试', kind: 'fact', content: '不应被转成技能的内容。' });
    await governance.submitCandidate(USER, rejectedCand.id);
    const rejected = await governance.reviewCandidate(USER, rejectedCand.id, { decision: 'reject', comment: '内容不足' });
    check('拒绝候选不生成技能', rejected.candidate.status === 'rejected' && rejected.skillId === null);
    check('拒绝后技能数量不增加', (await skillService.listSkills(USER)).length === 1);

    const [candAudits] = await db.query("SELECT action FROM kbit_audit_logs WHERE user_id = ? ORDER BY id ASC", [USER]);
    check('候选流程审计记录完整', ['skill_candidate.created', 'skill_candidate.submitted', 'skill_candidate.approved'].every((a) => candAudits.some((x) => x.action === a)));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage C-03（候选技能）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
