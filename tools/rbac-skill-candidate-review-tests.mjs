#!/usr/bin/env node
/**
 * RBAC-03 补充：技能候选提交/审核分离（owner/editor 提交；owner/reviewer 审核且非创建人）
 * 用法：node tools/rbac-skill-candidate-review-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const projects = require('../backend/services/projectsService');
const rbac = require('../backend/services/rbacService');
const governance = require('../backend/services/skillGovernanceService');
const EMAILS = ['rbacsc-owner@test.local', 'rbacsc-editor@test.local', 'rbacsc-reviewer@test.local', 'rbacsc-viewer@test.local', 'rbacsc-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  process.env.STUDIO_V2_SKILL_GOVERNANCE = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_skill_candidates WHERE project_id = ?', [projectId]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_skill_versions WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_skill_runs WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_skill_candidates WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_audit_logs WHERE user_id IN (?)', [userIds]);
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
    const [owner, editor, reviewer, viewer, outsider] = userIds;
    const created = await projects.create(owner, { name: 'RBAC Skill Candidate 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });

    const candidate = await governance.createCandidate(owner, { projectId, name: '审核分离候选', kind: 'checklist', triggerKind: 'review', roleKey: 'layout', content: '候选内容', rules: [] });
    process.env.STUDIO_V2_RBAC = 'true';
    process.env.STUDIO_V2_SKILL_GOVERNANCE = 'true';

    let denied = null;
    try { await governance.submitCandidate(viewer, candidate.id); } catch (err) { denied = err; }
    check('viewer 不能提交候选', denied?.code === 'RBAC_FORBIDDEN');
    const submitted = await governance.submitCandidate(editor, candidate.id);
    check('editor 可提交项目候选', submitted.status === 'in_review');
    denied = null;
    try { await governance.reviewCandidate(owner, candidate.id, { decision: 'approve' }); } catch (err) { denied = err; }
    check('候选创建人不能自审', denied?.code === 'SELF_REVIEW_FORBIDDEN');
    denied = null;
    try { await governance.reviewCandidate(editor, candidate.id, { decision: 'approve' }); } catch (err) { denied = err; }
    check('editor 角色不能审核候选', denied?.code === 'RBAC_FORBIDDEN');
    denied = null;
    try { await governance.reviewCandidate(outsider, candidate.id, { decision: 'approve' }); } catch (err) { denied = err; }
    check('非成员不能读/审候选', denied?.code === 'SKILL_CANDIDATE_NOT_FOUND');
    const reviewed = await governance.reviewCandidate(reviewer, candidate.id, { decision: 'approve', comment: 'reviewer 通过' });
    check('reviewer 可审核通过并创建技能', reviewed.candidate.status === 'published' && Boolean(reviewed.skillId));
    const [skill] = await db.query('SELECT user_id, project_id, status FROM kbit_knowledge_skills WHERE id = ?', [reviewed.skillId]);
    check('审核创建的技能归属候选创建人/项目', String(skill[0].user_id) === String(owner) && Number(skill[0].project_id) === Number(projectId) && skill[0].status === 'draft');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-03（技能候选审核分离）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
