#!/usr/bin/env node
/**
 * RBAC-02 补充：项目技能共享（成员可见/可匹配，编辑仍 owner）
 * 用法：node tools/rbac-skill-share-tests.mjs（测试库；结束后清理）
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
const projects = require('../backend/services/projectsService');
const rbac = require('../backend/services/rbacService');
const skillService = require('../backend/services/skillService');
const governance = require('../backend/services/skillGovernanceService');
const EMAILS = ['rbacs-owner@test.local', 'rbacs-editor@test.local', 'rbacs-viewer@test.local', 'rbacs-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (userIds.length) {
    await db.query('DELETE FROM kbit_skill_versions WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_skill_runs WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_skill_candidates WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds]);
  }
  if (projectId) {
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  await db.query('DELETE FROM kbit_users WHERE email IN (?)', [EMAILS]);
}

(async () => {
  try {
    await cleanup();
    userIds = [];
    for (const email of EMAILS) {
      const [r] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', [email, email.split('@')[0], 'test']);
      userIds.push(String(r.insertId));
    }
    const [owner, editor, viewer, outsider] = userIds;
    const created = await projects.create(owner, { name: 'RBAC Skill Share 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });
    process.env.STUDIO_V2_RBAC = 'true';

    const skill = await skillService.createSkill(owner, { name: '项目共享技能', kind: 'checklist', content: '校核清单', triggerKind: 'review', roleKey: 'layout', projectId, rules: [{ type: 'contains', value: '校核', message: '缺少校核' }] });
    check('editor 列表可见 owner 项目技能', (await skillService.listSkills(editor)).some((s) => s.id === skill.id));
    check('viewer 列表可见 owner 项目技能', (await skillService.listSkills(viewer)).some((s) => s.id === skill.id));
    check('非成员列表不可见项目技能', !(await skillService.listSkills(outsider)).some((s) => s.id === skill.id));
    const matched = await skillService.listSkillsForTask(editor, { kind: 'review', roleKey: 'layout' });
    check('任务匹配命中 owner 项目技能', matched.some((s) => s.id === skill.id));
    const applied = await skillService.applySkills(editor, { kind: 'review', roleKey: 'layout', text: '本项已校核' });
    check('editor 任务应用 owner 项目技能', applied.results.some((r) => r.id === skill.id && r.pass === true));
    const metrics = await governance.listSkillMetrics(owner);
    const m = metrics.find((x) => x.id === skill.id);
    check('成员运行计入 owner 技能指标', m && m.runCount === 1 && m.passRuns === 1);
    let denied = null;
    try { await skillService.updateSkill(editor, skill.id, { content: '越权修改' }); } catch (err) { denied = err; }
    check('editor 不能修改 owner 技能', denied?.code === 'SKILL_NOT_FOUND');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（项目技能共享）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
