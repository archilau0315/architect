#!/usr/bin/env node
/**
 * RBAC-02 测试（服务层）：开关开启后成员可见项目、非成员不可见；角色权限仍生效
 * 用法：node tools/rbac-access-tests.mjs（测试库；结束后清理）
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
const EMAILS = ['rbac2-owner@test.local', 'rbac2-editor@test.local', 'rbac2-viewer@test.local', 'rbac2-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userIds.length) {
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
    const created = await projects.create(owner, { name: 'RBAC2 测试项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    const ownerList = await projects.list(owner);
    const editorList = await projects.list(editor);
    const outsiderList = await projects.list(outsider);
    check('owner 能看到项目', ownerList.some((p) => p.id === projectId));
    check('editor 成员能看到项目', editorList.some((p) => p.id === projectId));
    check('非成员看不到项目', !outsiderList.some((p) => p.id === projectId));

    const viewerDetail = await projects.get(viewer, projectId);
    check('viewer 成员可读取项目', viewerDetail.id === projectId);
    let outsiderGet = null;
    try { await projects.get(outsider, projectId); } catch (err) { outsiderGet = err; }
    check('非成员读取项目被拒绝', outsiderGet?.code === 'PROJECT_NOT_FOUND');
    await rbac.requireProjectRole(editor, projectId, ['owner', 'editor']);
    let viewerEdit = null;
    try { await rbac.requireProjectRole(viewer, projectId, ['owner', 'editor']); } catch (err) { viewerEdit = err; }
    check('viewer 编辑权限被拒绝', viewerEdit?.code === 'RBAC_FORBIDDEN');
    await projects.update(editor, projectId, { description: 'editor 可编辑项目' });
    const editorUpdated = await projects.get(editor, projectId);
    check('editor 可更新项目', editorUpdated.description === 'editor 可编辑项目');
    let viewerUpdate = null;
    try { await projects.update(viewer, projectId, { description: 'viewer 不可编辑' }); } catch (err) { viewerUpdate = err; }
    check('viewer 更新项目被拒绝', viewerUpdate?.code === 'RBAC_FORBIDDEN');

    process.env.STUDIO_V2_RBAC = 'false';
    const ownerListOff = await projects.list(owner);
    const editorListOff = await projects.list(editor);
    check('关闭开关后 editor 不再列出 owner 项目', ownerListOff.some((p) => p.id === projectId) && !editorListOff.some((p) => p.id === projectId));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（项目访问）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
