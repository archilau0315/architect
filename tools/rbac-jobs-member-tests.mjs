#!/usr/bin/env node
/**
 * RBAC-02 补充：jobs 成员可见（input_json.projectId）与创建角色校验（HTTP 测试）
 * 用法：node tools/rbac-jobs-member-tests.mjs（测试库；结束后清理）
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
const jobsRouter = require('../backend/routes/jobs');
const projects = require('../backend/services/projectsService');
const rbac = require('../backend/services/rbacService');
const EMAILS = ['rbacjo-owner@test.local', 'rbacjo-editor@test.local', 'rbacjo-viewer@test.local', 'rbacjo-outsider@test.local'];
let userIds = [];
let projectId = null;
let server = null;

function tokenFor(id) { return Buffer.from(JSON.stringify({ user_id: String(id) })).toString('base64'); }
async function http(method, urlPath, userId, body) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${urlPath}`, {
    method, headers: { 'Content-Type': 'application/json', 'X-Session-Token': tokenFor(userId) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null; try { data = await response.json(); } catch {}
  return { status: response.status, body: data };
}

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query("DELETE FROM kbit_jobs WHERE job_id LIKE 'rbacjo-%'");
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
    const created = await projects.create(owner, { name: 'RBAC Jobs 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });
    const jobId = 'rbacjo-job-1';
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, priority, status, progress, input_json) VALUES (?, ?, 'ppt', 'local', 'local', 0, 'succeeded', 100, ?)", [jobId, owner, JSON.stringify({ projectId })]);
    const cancelJobId = 'rbacjo-cancel-1';
    const retryJobId = 'rbacjo-retry-1';
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, priority, status, progress, input_json) VALUES (?, ?, 'ppt', 'local', 'local', 0, 'queued', 0, ?)", [cancelJobId, owner, JSON.stringify({ projectId })]);
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, priority, status, progress, input_json, attempts) VALUES (?, ?, 'ppt', 'local', 'local', 0, 'failed', 0, ?, 99)", [retryJobId, owner, JSON.stringify({ projectId })]);

    const app = express();
    app.use(express.json());
    app.use('/api/jobs', jobsRouter);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    process.env.STUDIO_V2_RBAC = 'true';

    const editorList = await http('GET', '/api/jobs', editor);
    check('editor 列表可见项目 job', editorList.status === 200 && editorList.body.jobs.some((j) => j.jobId === jobId));
    const outsiderList = await http('GET', '/api/jobs', outsider);
    check('非成员列表不可见 job', outsiderList.status === 200 && !outsiderList.body.jobs.some((j) => j.jobId === jobId));
    const viewerRead = await http('GET', `/api/jobs/${jobId}`, viewer);
    check('viewer 可读 job 详情', viewerRead.status === 200 && viewerRead.body.job.jobId === jobId);
    const outsiderRead = await http('GET', `/api/jobs/${jobId}`, outsider);
    check('非成员读 job 被拒', outsiderRead.status === 404);
    const viewerCreate = await http('POST', '/api/jobs', viewer, { type: 'ppt', input: { projectId, slides: [] } });
    check('viewer 不能创建项目 job', viewerCreate.status === 403 && viewerCreate.body?.error?.code === 'RBAC_FORBIDDEN');
    const outsiderCreate = await http('POST', '/api/jobs', outsider, { type: 'ppt', input: { projectId, slides: [] } });
    check('非成员不能创建项目 job', outsiderCreate.status === 403 && outsiderCreate.body?.error?.code === 'RBAC_FORBIDDEN');
    let res = await http('POST', `/api/jobs/${cancelJobId}/cancel`, viewer);
    check('viewer 不能取消项目 job', res.status === 403 && res.body?.error?.code === 'JOB_FORBIDDEN');
    res = await http('POST', `/api/jobs/${cancelJobId}/cancel`, editor);
    check('editor 可取消项目 job', res.status === 200 && res.body?.success === true);
    res = await http('POST', `/api/jobs/${retryJobId}/retry`, outsider);
    check('非成员不能重试项目 job', res.status === 403);
    res = await http('POST', `/api/jobs/${retryJobId}/retry`, editor);
    check('editor 可进入重试校验（次数上限）', res.status === 429 && res.body?.error?.code === 'JOB_MAX_ATTEMPTS');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（Jobs 成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
