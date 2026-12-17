#!/usr/bin/env node
/**
 * RBAC-02 补充：交付版本成员可见 + G3 审批角色（owner/reviewer）
 * 用法：node tools/rbac-delivery-member-tests.mjs（测试库；结束后清理）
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
const delivery = require('../backend/services/deliveryService');
const EMAILS = ['rbacd-owner@test.local', 'rbacd-editor@test.local', 'rbacd-reviewer@test.local', 'rbacd-viewer@test.local', 'rbacd-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_deliverable_versions WHERE project_id = ?', [projectId]);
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
    const [owner, editor, reviewer, viewer, outsider] = userIds;
    const created = await projects.create(owner, { name: 'RBAC Delivery 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'reviewer' });
    await rbac.addMember(owner, projectId, { email: EMAILS[3], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    await db.query(
      "INSERT INTO kbit_deliverable_versions (user_id, project_id, title, formats_json, version, status, manifest_json, file_url) VALUES (?, ?, '交付稿', '[\"html\"]', 1, 'draft', '{}', '/api/upload/studio/rbac-delivery.html')",
      [owner, projectId]
    );

    const viewerState = await delivery.getDeliveryState(viewer, projectId);
    check('viewer 可读交付版本', viewerState.versions.length === 1 && viewerState.g3.approved === false);
    let denied = null;
    try { await delivery.getDeliveryState(outsider, projectId); } catch (err) { denied = err; }
    check('非成员不能读交付状态', denied?.code === 'PROJECT_NOT_FOUND');
    denied = null;
    try { await delivery.approveG3(viewer, projectId, { comment: 'viewer' }); } catch (err) { denied = err; }
    check('viewer 不能审批 G3', denied?.code === 'RBAC_FORBIDDEN');
    denied = null;
    try { await delivery.approveG3(editor, projectId, { comment: 'editor' }); } catch (err) { denied = err; }
    check('editor 不能审批 G3', denied?.code === 'RBAC_FORBIDDEN');
    const approved = await delivery.approveG3(reviewer, projectId, { comment: 'reviewer G3' });
    check('reviewer 可审批 G3 并转 final', approved.versions[0].status === 'final' && approved.g3.approved === true);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（Delivery 成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
