#!/usr/bin/env node
/**
 * RBAC-03 补充测试（G4 技能审批）：项目 reviewer/owner 可审非本人技能；技能 owner 不能自审；editor/viewer 不可审
 * 用法：node tools/rbac-g4-separation-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '..', 'backend', '.env') });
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
const skillService = require('../backend/services/skillService');
const governance = require('../backend/services/skillGovernanceService');
const EMAILS = ['rbac4-owner@test.local', 'rbac4-editor@test.local', 'rbac4-reviewer@test.local', 'rbac4-viewer@test.local'];
let userIds = [];
let projectId = null;
let skillIds = [];

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  for (const id of skillIds) {
    await db.query('DELETE FROM kbit_skill_versions WHERE skill_id = ?', [id]);
    await db.query('DELETE FROM kbit_knowledge_skills WHERE id = ?', [id]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_skill_versions WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_reviews WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_audit_logs WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds]);
  }
  if (projectId) {
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userIds.length) await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds]);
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
    const [owner, editor, reviewer, viewer] = userIds;
    const created = await projects.create(owner, { name: 'RBAC G4 测试项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });

    const editorSkill = await skillService.createSkill(editor, { name: '项目技能-编辑', kind: 'style', content: 'v1 内容', projectId });
    const ownerSkill = await skillService.createSkill(owner, { name: '项目技能-owner', kind: 'style', content: 'owner v1 内容', projectId });
    skillIds = [editorSkill.id, ownerSkill.id];
    const editorDraft = await governance.createDraftVersion(editor, editorSkill.id, { content: 'editor v2 内容' });
    const ownerDraft = await governance.createDraftVersion(owner, ownerSkill.id, { content: 'owner v2 内容' });

    process.env.STUDIO_V2_RBAC = 'true';
    const reviewerApproved = await governance.approveVersion(reviewer, editorDraft.id, { comment: 'reviewer 审核通过' });
    check('项目 reviewer 可审批 editor 技能版本', reviewerApproved.status === 'published');
    const [skillAfterReviewer] = await db.query('SELECT status, version, content FROM kbit_knowledge_skills WHERE id = ?', [editorSkill.id]);
    check('reviewer 审批后技能内容更新', skillAfterReviewer[0].status === 'published' && Number(skillAfterReviewer[0].version) === editorDraft.version && skillAfterReviewer[0].content === 'editor v2 内容');

    const editorDraft3 = await governance.createDraftVersion(editor, editorSkill.id, { content: 'editor v3 内容' });
    const ownerApproved = await governance.approveVersion(owner, editorDraft3.id, { comment: 'owner 审核通过' });
    check('项目 owner 可审批 editor 技能版本', ownerApproved.status === 'published');

    let self = null;
    try { await governance.approveVersion(owner, ownerDraft.id, { comment: '自审' }); } catch (err) { self = err; }
    check('技能 owner 不能审批自己的版本', self?.code === 'SELF_REVIEW_FORBIDDEN');
    let editorDenied = null;
    try { await governance.approveVersion(editor, editorDraft3.id, { comment: '编辑越权' }); } catch (err) { editorDenied = err; }
    check('editor 角色不能审批', editorDenied?.code === 'SKILL_REVIEW_FORBIDDEN');
    let viewerDenied = null;
    try { await governance.approveVersion(viewer, editorDraft3.id, { comment: '只读越权' }); } catch (err) { viewerDenied = err; }
    check('viewer 角色不能审批', viewerDenied?.code === 'SKILL_REVIEW_FORBIDDEN');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-03（G4 技能审批分离）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
