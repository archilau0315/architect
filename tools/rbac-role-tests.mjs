#!/usr/bin/env node
/**
 * RBAC-01 测试：项目成员、角色权限矩阵、最后 owner 保护
 * 用法：node tools/rbac-role-tests.mjs（测试库；结束后清理）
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
const EMAILS = ['rbac-owner@test.local', 'rbac-editor@test.local', 'rbac-reviewer@test.local', 'rbac-viewer@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  if (projectId) {
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds.map(String)]);
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds.map(String)]);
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
    const [owner, editor, reviewer, viewer] = userIds;
    const created = await projects.create(owner, { name: 'RBAC 测试项目' });
    projectId = created.id;
    const members = await rbac.listMembers(owner, projectId);
    check('创建项目自动写入 owner 成员', members.length === 1 && members[0].userId === owner && members[0].role === 'owner');

    check('owner 权限矩阵', rbac.can('owner', 'manage_members') && rbac.can('owner', 'delete') && rbac.can('owner', 'review'));
    check('editor 权限矩阵', rbac.can('editor', 'edit') && rbac.can('editor', 'submit') && !rbac.can('editor', 'review') && !rbac.can('editor', 'manage_members'));
    check('reviewer 权限矩阵', rbac.can('reviewer', 'review') && !rbac.can('reviewer', 'edit'));
    check('viewer 权限矩阵', rbac.can('viewer', 'view') && !rbac.can('viewer', 'edit') && !rbac.can('viewer', 'review'));

    const invitedEditor = await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    check('owner 按邮箱邀请 editor', invitedEditor.userId === editor && invitedEditor.role === 'editor');
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });
    let dup = null;
    try { await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'viewer' }); } catch (err) { dup = err; }
    check('重复邀请被拒绝', dup?.code === 'MEMBER_EXISTS');

    await rbac.requireProjectRole(editor, projectId, ['editor']);
    let reviewerDenied = null;
    try { await rbac.requireProjectRole(reviewer, projectId, ['editor']); } catch (err) { reviewerDenied = err; }
    check('reviewer 不能执行编辑权限', reviewerDenied?.code === 'RBAC_FORBIDDEN');
    await rbac.requireProjectRole(reviewer, projectId, ['reviewer']);
    let viewerDenied = null;
    try { await rbac.requireProjectRole(viewer, projectId, ['reviewer']); } catch (err) { viewerDenied = err; }
    check('viewer 不能执行审核权限', viewerDenied?.code === 'RBAC_FORBIDDEN');

    const updated = await rbac.updateMemberRole(owner, projectId, editor, 'reviewer');
    check('owner 可修改成员角色', updated.role === 'reviewer');
    let lastOwner = null;
    try { await rbac.updateMemberRole(owner, projectId, owner, 'editor'); } catch (err) { lastOwner = err; }
    check('最后一个 owner 不能被降级', lastOwner?.code === 'LAST_OWNER');
    let removeOwner = null;
    try { await rbac.removeMember(owner, projectId, owner); } catch (err) { removeOwner = err; }
    check('最后一个 owner 不能被移除', removeOwner?.code === 'LAST_OWNER');

    await rbac.updateMemberRole(owner, projectId, reviewer, 'owner');
    const demoted = await rbac.updateMemberRole(owner, projectId, owner, 'editor');
    check('存在新 owner 后可降级原 owner', demoted.role === 'editor');
    const removed = await rbac.removeMember(reviewer, projectId, viewer);
    check('owner 可移除成员', removed.ok === true);
    const after = await rbac.listMembers(reviewer, projectId);
    check('成员列表更新', after.length === 3 && after.filter((m) => m.role === 'owner').length === 1);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-01（角色与成员）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
