#!/usr/bin/env node
/**
 * E-04 测试：技能指标、退役/恢复、项目复盘生成技能候选
 * 用法：node tools/stage-e-retro-tests.mjs（测试库；结束后清理）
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
const governance = require('../backend/services/skillGovernanceService');
const retro = require('../backend/services/retroService');
const USER = 'stage-e-retro-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_skill_candidates WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_feedback WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const skill = await skillService.createSkill(USER, { name: 'E04 复盘技能', kind: 'checklist', content: '复盘检查清单', triggerKind: 'review', roleKey: 'layout' });
    await db.query("INSERT INTO kbit_skill_runs (user_id, skill_id, task_kind, result, detail) VALUES (?, ?, 'review', 'pass', 'ok')", [USER, skill.id]);
    await db.query("INSERT INTO kbit_skill_runs (user_id, skill_id, task_kind, result, detail) VALUES (?, ?, 'review', 'pass', 'ok')", [USER, skill.id]);
    await db.query("INSERT INTO kbit_skill_runs (user_id, skill_id, task_kind, result, detail) VALUES (?, ?, 'review', 'fail', 'missing')", [USER, skill.id]);

    const metrics = await governance.listSkillMetrics(USER);
    const m = metrics.find((x) => x.id === skill.id);
    check('技能指标统计运行/通过/通过率', m && m.runCount === 3 && m.passRuns === 2 && m.passRate === 0.67, JSON.stringify(m));

    await governance.retireSkill(USER, skill.id);
    const [retired] = await db.query('SELECT status, enabled FROM kbit_knowledge_skills WHERE id = ?', [skill.id]);
    check('退役后技能归档且停用', retired[0].status === 'archived' && Number(retired[0].enabled) === 0);
    const taskSkills = await skillService.listSkillsForTask(USER, { kind: 'review', roleKey: 'layout' });
    check('退役技能不参与任务匹配', !taskSkills.some((s) => s.id === skill.id));
    await governance.restoreSkill(USER, skill.id);
    const [restored] = await db.query('SELECT status, enabled FROM kbit_knowledge_skills WHERE id = ?', [skill.id]);
    check('恢复后技能重新发布启用', restored[0].status === 'published' && Number(restored[0].enabled) === 1);

    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'E04 复盘项目')", [USER]);
    await db.query("INSERT INTO kbit_task_feedback (user_id, project_id, verdict, comment) VALUES (?, ?, 'reject', '待确认：层高需复核')", [USER, p.insertId]);
    const candidate = await retro.generateRetroCandidate(USER, p.insertId);
    check('项目复盘生成技能候选（草稿）', candidate.status === 'draft' && candidate.projectId === p.insertId && candidate.name.includes('复盘候选'));
    check('复盘候选包含项目、反馈与待确认', candidate.content.content.includes('E04 复盘项目') && candidate.content.content.includes('层高需复核') && candidate.content.content.includes('待确认'));
    check('复盘候选带项目来源引用', Array.isArray(candidate.sourceRefs) && candidate.sourceRefs.some((r) => r.type === 'project' && Number(r.id) === p.insertId));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nE-04（技能复盘与退役）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
