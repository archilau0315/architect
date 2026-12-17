#!/usr/bin/env node
/**
 * RBAC-02 补充：设计方向成员可见 + owner/editor 生成/选定；G2 成员状态
 * 用法：node tools/rbac-direction-member-tests.mjs（测试库；结束后清理）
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
const directions = require('../backend/services/directionService');
const EMAILS = ['rbacdir-owner@test.local', 'rbacdir-editor@test.local', 'rbacdir-viewer@test.local', 'rbacdir-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_directions WHERE project_id = ?', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC Direction 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    const [brief] = await db.query("INSERT INTO kbit_design_briefs (user_id, project_id, status, current_version) VALUES (?, ?, 'confirmed', 1)", [owner, projectId]);
    await db.query("INSERT INTO kbit_design_brief_versions (brief_id, project_id, user_id, version, content_json, status, confirmed_at) VALUES (?, ?, ?, 1, '{}', 'confirmed', NOW())", [brief.insertId, projectId, owner]);
    process.env.STUDIO_V2_RBAC = 'true';

    const generated = await directions.generateDirections(editor, projectId);
    check('editor 可生成方向', generated.directions.length === 3);
    const viewerState = await directions.listState(viewer, projectId);
    check('viewer 可读 owner 项目的方向与 G2 状态', viewerState.directions.length === 3 && viewerState.g2.g1Approved === true);
    let denied = null;
    try { await directions.generateDirections(viewer, projectId); } catch (err) { denied = err; }
    check('viewer 不能生成方向', denied?.code === 'RBAC_FORBIDDEN');
    denied = null;
    try { await directions.listState(outsider, projectId); } catch (err) { denied = err; }
    check('非成员不能读方向', denied?.code === 'PROJECT_NOT_FOUND');
    const selected = await directions.selectDirection(editor, viewerState.directions[0].id, { comment: 'editor G2' });
    check('editor 可选定方向（G2）', selected.directions.some((d) => d.status === 'approved') && selected.g2.approved === true);
    denied = null;
    try { await directions.selectDirection(viewer, viewerState.directions[1].id, { comment: 'viewer' }); } catch (err) { denied = err; }
    check('viewer 不能选定方向', denied?.code === 'RBAC_FORBIDDEN');
    check('成员可读 G2 已批准状态', (await directions.isG2Approved(viewer, projectId)) === true);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（Direction 成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
