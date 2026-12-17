#!/usr/bin/env node
/**
 * RBAC-02 补充：设计 Brief G1 写入（editor 可草稿/修改/确认/修订；viewer 拒绝）
 * 用法：node tools/rbac-designbrief-member-tests.mjs（测试库；结束后清理）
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
const briefs = require('../backend/services/designBriefService');
const EMAILS = ['rbacg1-owner@test.local', 'rbacg1-editor@test.local', 'rbacg1-viewer@test.local', 'rbacg1-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_design_brief_versions WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_design_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_reviews WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_audit_logs WHERE project_id = ?', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC G1 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });
    process.env.STUDIO_V2_RBAC = 'true';

    const draft = await briefs.createDraft(editor, projectId);
    check('editor 可创建项目 Brief 草稿', Boolean(draft.brief?.id) && draft.currentVersion?.status === 'draft');
    const briefId = draft.brief.id;
    const ownerState = await briefs.getBriefState(owner, projectId);
    check('owner 可读 editor 创建的 Brief', ownerState.brief?.id === briefId);
    let denied = null;
    try { await briefs.createDraft(outsider, projectId); } catch (err) { denied = err; }
    check('非成员不能创建 Brief', denied?.code === 'PROJECT_NOT_FOUND');
    denied = null;
    try { await briefs.updateBrief(viewer, briefId, { content: { fields: { totalArea: { label: '总建筑面积', value: 100, unit: '㎡' } } } }); } catch (err) { denied = err; }
    check('viewer 不能修改 Brief', denied?.code === 'RBAC_FORBIDDEN');
    await briefs.updateBrief(editor, briefId, { content: { fields: { totalArea: { label: '总建筑面积', value: 200, unit: '㎡' } } } });
    check('editor 可修改 Brief 草稿', (await briefs.getBriefState(viewer, projectId)).currentVersion.content.fields.totalArea.value === 200);
    const confirmed = await briefs.confirmBrief(editor, briefId, { expectedVersion: 1, comment: 'editor G1' });
    check('editor 可确认 Brief（G1）', confirmed.currentVersion.status === 'confirmed' && (await briefs.isG1Approved(viewer, projectId)) === true);
    denied = null;
    try { await briefs.reviseBrief(viewer, briefId); } catch (err) { denied = err; }
    check('viewer 不能修订 Brief', denied?.code === 'RBAC_FORBIDDEN');
    const revised = await briefs.reviseBrief(editor, briefId);
    check('editor 可修订生成新版本草稿', revised.currentVersion.version === 2 && revised.currentVersion.status === 'draft');
    check('修订后 G1 需重新确认', (await briefs.isG1Approved(viewer, projectId)) === false);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（DesignBrief G1 写入）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
