#!/usr/bin/env node
/**
 * RBAC-02 补充：知识库来源/切片/图片/检索的项目成员可见性
 * 用法：node tools/rbac-knowledge-member-tests.mjs（测试库；结束后清理）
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
const knowledge = require('../backend/services/knowledgeService');
const EMAILS = ['rbacj-owner@test.local', 'rbacj-editor@test.local', 'rbacj-viewer@test.local', 'rbacj-outsider@test.local'];
let userIds = [];
let projectId = null;

async function cleanup() {
  process.env.STUDIO_V2_RBAC = 'false';
  if (projectId) {
    await db.query('DELETE FROM kbit_knowledge_chunks WHERE source_id IN (SELECT id FROM kbit_knowledge_sources WHERE project_id = ?)', [projectId]);
    await db.query('DELETE FROM kbit_knowledge_assets WHERE source_id IN (SELECT id FROM kbit_knowledge_sources WHERE project_id = ?)', [projectId]);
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
    const created = await projects.create(owner, { name: 'RBAC Knowledge 项目' });
    projectId = created.id;
    await rbac.addMember(owner, projectId, { email: EMAILS[1], role: 'editor' });
    await rbac.addMember(owner, projectId, { email: EMAILS[2], role: 'viewer' });

    process.env.STUDIO_V2_RBAC = 'true';
    const [src] = await db.query("INSERT INTO kbit_knowledge_sources (user_id, project_id, name, kind, mime, size_bytes, status, chunk_count) VALUES (?, ?, '场地资料', 'file', 'text/markdown', 10, 'ready', 1)", [owner, projectId]);
    await db.query("INSERT INTO kbit_knowledge_chunks (user_id, source_id, seq, content, tokens) VALUES (?, ?, 1, '设计资料：场地高差约 2 米', 8)", [owner, src.insertId]);
    const [asset] = await db.query("INSERT INTO kbit_knowledge_assets (user_id, source_id, path, name, mime, size_bytes, caption) VALUES (?, ?, '/tmp/rbac8.jpg', '场地图片', 'image/jpeg', 100, '场地')", [owner, src.insertId]);

    const viewerSources = await knowledge.listSources(viewer, projectId);
    check('viewer 列表可见 owner 来源', viewerSources.length === 1 && viewerSources[0].id === src.insertId);
    const editorDetail = await knowledge.getSource(editor, src.insertId);
    check('editor 可读来源切片与图片', editorDetail.chunks.length === 1 && editorDetail.assets.length === 1);
    const assetRow = await knowledge.getAsset(viewer, asset.insertId);
    check('viewer 可读知识图片', assetRow.name === '场地图片');
    const found = await knowledge.search(viewer, '场地', projectId);
    check('viewer 可检索 owner 资料', found.results.length > 0);

    let denied = null;
    try { await knowledge.getSource(outsider, src.insertId); } catch (err) { denied = err; }
    check('非成员不能读来源', denied?.code === 'SOURCE_NOT_FOUND');
    denied = null;
    try { await knowledge.getAsset(outsider, asset.insertId); } catch (err) { denied = err; }
    check('非成员不能读知识图片', denied?.code === 'ASSET_NOT_FOUND');
    denied = null;
    try { await knowledge.search(outsider, '场地', projectId); } catch (err) { denied = err; }
    check('非成员不能检索项目资料', denied?.code === 'SOURCE_NOT_FOUND');
    check('非成员列表为空', (await knowledge.listSources(outsider, projectId)).length === 0);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nRBAC-02（Knowledge 成员可见性）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
