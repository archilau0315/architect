#!/usr/bin/env node
/**
 * Stage C-02 测试：检索引用定位（source/chunk/seq）与 buildContext 引用/技能反馈
 * 用法：node tools/stage-c-citation-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;
delete process.env.STUDIO_V2_SOURCE_GRANTS;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const knowledge = require('../backend/services/knowledgeService');
const USER = 'stagec-citation-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_knowledge_chunks WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_assets WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_import_files WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const ingested = await knowledge.ingestText({
      userId: USER,
      name: '引用测试资料.md',
      kind: 'note',
      content: 'citation-token 建筑构思：南向庭院与木格栅立面，用于引用定位测试。\n\n第二段：剖面高差与采光分析。'
    });
    check('导入测试资料并切分片段', ingested.id > 0 && ingested.chunkCount >= 1);

    const search = await knowledge.search(USER, 'citation-token');
    const hit = search.results[0];
    check('检索结果带引用对象', Boolean(hit && hit.citation));
    check('引用包含来源/片段/序号', Boolean(hit?.citation) && hit.citation.sourceId === ingested.id && Boolean(hit.citation.chunkId) && hit.citation.seq === hit.seq && hit.citation.sourceName === '引用测试资料.md');

    const context = await knowledge.buildContext(USER, 'citation-token', { kind: 'program', roleKey: 'layout' });
    check('buildContext 返回引用列表', Array.isArray(context.citations) && context.citations.length > 0 && context.citations[0].chunkId === hit.id);
    check('上下文文本带来源标记', context.text.includes('引用测试资料.md #1'));
    check('buildContext 返回技能命中与原因', Array.isArray(context.skills) && context.skills.length > 0 && Boolean(context.skills[0].reason) && Number(context.skills[0].version) >= 1);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage C-02（引用定位）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
