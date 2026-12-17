#!/usr/bin/env node
/**
 * RBAC-02/03 补充：项目技能版本与候选的成员只读可见
 * 用法：node tools/rbac-skill-version-member-tests.mjs（测试库；结束后清理）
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
const EMAILS = ['rbacsv-owner@test.local', 'rbacsv-editor@test.local', 'rbacsv-viewer@test.local', 'rbacsv-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_skill_candidates WHERE project_id = ?', [projectId]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_skill_versions WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_skill_runs WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_skill_candidates WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds]);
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
    const created = await projects.create(owner, { name: 'RBAC Skill Version 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    const skill = await skillService.createSkill(owner, { name: '版本共享技能', kind: 'checklist', content: 'v1 内容', projectId });
    await governance.createDraftVersion(owner, skill.id, { content: 'v2 草稿' });
    const candidate = await governance.createCandidate(owner, { projectId, name: '共享候选', kind: 'checklist', triggerKind: 'review', roleKey: 'layout', content: '候选内容', rules: [] });
    process.env.STUDIO_V2_RBAC = 'true';

    const editorVersions = await governance.listVersions(editor, skill.id);
    check('editor 可读项目技能版本', editorVersions.length >= 1 && editorVersions.some((v) => v.content?.content === 'v2 草稿'));
    const viewerVersions = await governance.listVersions(viewer, skill.id);
    check('viewer 可读项目技能版本', viewerVersions.length >= 1);
    let denied = null;
    try { await governance.listVersions(outsider, skill.id); } catch (err) { denied = err; }
    check('非成员不能读技能版本', denied?.code === 'SKILL_NOT_FOUND');
    const editorCandidates = await governance.listCandidates(editor);
    check('editor 可读项目技能候选', editorCandidates.some((c) => c.id === candidate.id));
    const outsiderCandidates = await governance.listCandidates(outsider);
    check('非成员读不到项目技能候选', !outsiderCandidates.some((c) => c.id === candidate.id));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（技能版本/候选成员只读）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
