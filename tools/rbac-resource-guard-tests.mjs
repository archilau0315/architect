#!/usr/bin/env node
/**
 * RBAC-02 资源守卫测试（mock HTTP）：briefs / reports / artifacts / knowledge 成员与写权限
 * 用法：node tools/rbac-resource-guard-tests.mjs（测试库；结束后清理）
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
const { resourceGuard } = require('../backend/middleware/rbacResourceGuard');
const EMAILS = ['rbacg-owner@test.local', 'rbacg-editor@test.local', 'rbacg-viewer@test.local', 'rbacg-outsider@test.local'];
let userIds = [];
let projectId = null;

function tokenFor(userId) {
  return Buffer.from(JSON.stringify({ user_id: String(userId) })).toString('base64');
}
function invoke(userId, method, reqPath, query = {}, body = {}) {
  return new Promise((resolve) => {
    const req = { headers: { 'x-session-token': tokenFor(userId) }, method, path: reqPath, query, body };
    const res = {
      status(code) { this.code = code; return this; },
      json(payload) { resolve({ code: this.code || 200, payload }); return this; }
    };
    resourceGuard(req, res, () => resolve({ code: 200, allowed: true }));
  });
}

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_report_versions WHERE project_id = ?', [projectId]);
    const [arts] = await db.query('SELECT id FROM kbit_artifacts WHERE project_id = ?', [projectId]);
    for (const a of arts) {
      await db.query('DELETE FROM kbit_artifact_versions WHERE artifact_id = ?', [a.id]);
      await db.query('DELETE FROM kbit_artifact_links WHERE artifact_version_id IN (SELECT id FROM kbit_artifact_versions WHERE artifact_id = ?)', [a.id]);
    }
    await db.query('DELETE FROM kbit_artifacts WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_knowledge_sources WHERE project_id = ?', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC 资源守卫项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title) VALUES (?, ?, '守卫任务单')", [editor, projectId]);
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction) VALUES (?, ?, 1, 'review', '守卫任务项', '校核')", [brief.insertId, editor]);
    const [report] = await db.query("INSERT INTO kbit_report_versions (user_id, project_id, version, title, content_json) VALUES (?, ?, 1, '守卫汇报', '{}')", [owner, projectId]);
    const [artifact] = await db.query("INSERT INTO kbit_artifacts (user_id, project_id, kind, title, current_version) VALUES (?, ?, 'image', '守卫素材', 1)", [editor, projectId]);
    const [version] = await db.query("INSERT INTO kbit_artifact_versions (artifact_id, user_id, project_id, version, file_url) VALUES (?, ?, ?, 1, '/api/upload/studio/guard.jpg')", [artifact.insertId, editor, projectId]);
    const [source] = await db.query("INSERT INTO kbit_knowledge_sources (user_id, project_id, name, kind, mime, size_bytes, status, chunk_count) VALUES (?, ?, '守卫来源', 'file', 'text/markdown', 1, 'ready', 0)", [editor, projectId]);

    process.env.STUDIO_V2_RBAC = 'true';
    const briefPath = `/briefs/items/${item.insertId}`;
    check('owner 可读任务项', (await invoke(owner, 'GET', briefPath)).allowed === true);
    check('editor 可读任务项', (await invoke(editor, 'GET', briefPath)).allowed === true);
    check('viewer 可读任务项', (await invoke(viewer, 'GET', briefPath)).allowed === true);
    let blocked = await invoke(outsider, 'GET', briefPath);
    check('非成员读任务项被拒绝', blocked.code === 403 && blocked.payload?.error?.code === 'RBAC_FORBIDDEN');
    blocked = await invoke(viewer, 'PATCH', briefPath);
    check('viewer 写任务项被拒绝', blocked.code === 403);
    check('editor 写任务项通过守卫', (await invoke(editor, 'PATCH', briefPath)).allowed === true);

    check('owner 可读汇报', (await invoke(owner, 'GET', `/reports/${report.insertId}`)).allowed === true);
    blocked = await invoke(outsider, 'GET', `/reports/${report.insertId}`);
    check('非成员读汇报被拒绝', blocked.code === 403);
    check('editor 可装配汇报', (await invoke(editor, 'POST', '/reports/assemble', {}, { projectId, title: 'x' })).allowed === true);
    blocked = await invoke(viewer, 'POST', '/reports/assemble', {}, { projectId, title: 'x' });
    check('viewer 装配汇报被拒绝', blocked.code === 403);

    check('editor 可读素材版本', (await invoke(editor, 'GET', `/artifacts/${artifact.insertId}`)).allowed === true);
    blocked = await invoke(outsider, 'GET', `/artifacts/versions/${version.insertId}`);
    check('非成员读素材版本被拒绝', blocked.code === 403);
    blocked = await invoke(viewer, 'POST', `/artifacts/${artifact.insertId}/versions`, {}, { prompt: 'x' });
    check('viewer 追加素材版本被拒绝', blocked.code === 403);

    check('viewer 可读知识来源', (await invoke(viewer, 'GET', `/knowledge/sources/${source.insertId}`)).allowed === true);
    blocked = await invoke(outsider, 'GET', `/knowledge/sources/${source.insertId}`);
    check('非成员读知识来源被拒绝', blocked.code === 403);
    blocked = await invoke(outsider, 'POST', '/reports/retro', {}, { projectId });
    check('非成员生成复盘候选被拒绝', blocked.code === 403);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（资源守卫）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
