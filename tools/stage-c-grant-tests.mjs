#!/usr/bin/env node
/**
 * Stage C-01 测试：只读目录授权、导入门禁、排除项、撤销后检索屏蔽
 * 用法：node tools/stage-c-grant-tests.mjs（测试库 + 工作区内临时目录，结束后清理）
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(testsDir, '..');
require('../backend/node_modules/dotenv').config({ path: path.join(rootDir, 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;
process.env.IMPORT_ROOTS = rootDir;
process.env.STUDIO_V2_SOURCE_GRANTS = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const grants = require('../backend/services/sourceGrantService');
const knowledge = require('../backend/services/knowledgeService');
const runImport = require('../backend/services/knowledgeImportService').runImport;
const USER = 'stagec-grant-user';
const TEMP_DIR = path.join(rootDir, '.tmp-c01-grant-docs');

async function cleanup() {
  await db.query('DELETE FROM kbit_knowledge_chunks WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_assets WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_import_files WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_source_grants WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
  try { fs.rmSync(TEMP_DIR, { recursive: true, force: true }); } catch {}
}

(async () => {
  try {
    await cleanup();
    fs.mkdirSync(TEMP_DIR, { recursive: true });
    fs.writeFileSync(path.join(TEMP_DIR, 'keep.md'), 'grant-visibility-token 方案资料：只读授权后可以检索到这段内容。');
    fs.writeFileSync(path.join(TEMP_DIR, 'skip.md'), 'excluded-token 被排除目录的文件不应被导入。');

    const [p] = await db.query('INSERT INTO kbit_studio_projects (user_id, name, root_path) VALUES (?, ?, ?)', [USER, 'C01 授权测试', TEMP_DIR]);
    const projectId = p.insertId;

    let blocked = null;
    try { await grants.requireActiveGrant(USER, projectId, TEMP_DIR); } catch (err) { blocked = err; }
    check('未授权时导入门禁拒绝', blocked?.code === 'SOURCE_GRANT_REQUIRED');

    let grant = await grants.createGrant(USER, projectId, { rootPath: TEMP_DIR, excludes: ['skip.md'] });
    check('创建只读目录授权', grant.status === 'active' && grant.rootPath === path.resolve(TEMP_DIR) && grant.excludes.includes('skip.md'));
    const again = await grants.createGrant(USER, projectId, {});
    check('重复授权复用现有记录', again.id === grant.id);

    const result = await runImport({ userId: USER, projectId, root: TEMP_DIR });
    check('授权导入按排除项跳过文件', result.imported === 1 && result.skipped >= 1, JSON.stringify(result));
    const [sources] = await db.query('SELECT id, name, grant_id FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
    check('来源记录关联授权', sources.length === 1 && Number(sources[0].grant_id) === grant.id);

    const activeSearch = await knowledge.search(USER, 'grant-visibility-token', projectId);
    check('有效授权下检索命中', activeSearch.results.length === 1);
    const hiddenSearch = await knowledge.search(USER, 'excluded-token', projectId);
    check('被排除文件未被导入检索', hiddenSearch.results.length === 0);
    const listedActive = await knowledge.listSources(USER, projectId);
    check('来源列表显示授权信息', listedActive.length === 1 && listedActive[0].grantId === grant.id && listedActive[0].grantStatus === 'active');

    const revoked = await grants.revokeGrant(USER, grant.id);
    check('撤销授权', revoked.status === 'revoked' && Boolean(revoked.revokedAt));
    const revokedSearch = await knowledge.search(USER, 'grant-visibility-token', projectId);
    check('撤销后检索不再命中原文片段', revokedSearch.results.length === 0);
    const listedRevoked = await knowledge.listSources(USER, projectId);
    check('撤销后来源列表不再显示', listedRevoked.length === 0);
    let sourceHidden = false;
    try { await knowledge.getSource(USER, sources[0].id); } catch (err) { sourceHidden = err.code === 'SOURCE_NOT_FOUND'; }
    check('撤销后来源详情不可读取', sourceHidden === true);
    const [audits] = await db.query("SELECT action FROM kbit_audit_logs WHERE user_id = ? AND action IN ('source_grant.created','source_grant.revoked')", [USER]);
    check('授权/撤销写入审计日志', audits.length === 2);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage C-01（目录授权）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
