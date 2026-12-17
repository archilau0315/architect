#!/usr/bin/env node
/**
 * RBAC-02 补充：画布文档成员可见/编辑/删除（studio 路由 HTTP 测试）
 * 用法：node tools/rbac-canvas-member-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DEV_NO_AUTH = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const express = require('../backend/node_modules/express');
const studioRouter = require('../backend/routes/studio');
const projects = require('../backend/services/projectsService');
const rbac = require('../backend/services/rbacService');
const EMAILS = ['rbacv-owner@test.local', 'rbacv-editor@test.local', 'rbacv-viewer@test.local', 'rbacv-outsider@test.local'];
let userIds = [];
let projectId = null;
let server = null;

function tokenFor(id) { return Buffer.from(JSON.stringify({ user_id: String(id) })).toString('base64'); }
async function http(method, urlPath, userId, body) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': tokenFor(userId) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  try { data = await response.json(); } catch {}
  return { status: response.status, body: data };
}

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_studio_documents WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_project_members WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userIds.length) {
    await db.query('DELETE FROM kbit_project_members WHERE user_id IN (?)', [userIds]);
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id IN (?)', [userIds]);
  }
  await db.query('DELETE FROM kbit_users WHERE email IN (?)', [EMAILS]);
  if (server) { await new Promise((resolve) => server.close(resolve)); server = null; }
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
    const created = await projects.create(owner, { name: 'RBAC Canvas 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });
    const [doc] = await db.query("INSERT INTO kbit_studio_documents (user_id, project_id, title, snapshot_json) VALUES (?, ?, '画布 A', '{}')", [owner, projectId]);
    const docId = doc.insertId;

    const app = express();
    app.use(express.json());
    app.use('/api/studio', studioRouter);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    process.env.STUDIO_V2_RBAC = 'true';

    const editorList = await http('GET', `/api/studio/documents?projectId=${projectId}`, editor);
    check('editor 列表可见 owner 画布', editorList.status === 200 && editorList.body.documents.some((d) => d.id === docId));
    const outsiderList = await http('GET', `/api/studio/documents?projectId=${projectId}`, outsider);
    check('非成员列表看不到画布', outsiderList.status === 200 && outsiderList.body.documents.length === 0);
    const viewerRead = await http('GET', `/api/studio/documents/${docId}`, viewer);
    check('viewer 可读画布', viewerRead.status === 200 && viewerRead.body.document.id === docId);
    const outsiderRead = await http('GET', `/api/studio/documents/${docId}`, outsider);
    check('非成员读取画布被拒', outsiderRead.status === 404);
    let res = await http('POST', '/api/studio/documents', viewer, { id: docId, title: 'viewer 改', snapshot: { a: 1 } });
    check('viewer 修改画布被拒', res.status === 403 && res.body?.error?.code === 'RBAC_FORBIDDEN');
    res = await http('POST', '/api/studio/documents', editor, { id: docId, title: 'editor 改', snapshot: { a: 1 } });
    check('editor 可修改画布', res.status === 200 && res.body?.success === true);
    res = await http('POST', '/api/studio/documents', editor, { projectId, title: 'editor 新建', snapshot: { a: 2 } });
    check('editor 可在项目新建画布', res.status === 200 && res.body?.success === true);
    res = await http('DELETE', `/api/studio/documents/${docId}`, viewer);
    check('viewer 删除画布被拒', res.status === 403);
    res = await http('DELETE', `/api/studio/documents/${docId}`, editor);
    check('editor 可删除画布', res.status === 200 && res.body?.success === true);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（Canvas 文档成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
