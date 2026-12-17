#!/usr/bin/env node
/**
 * E-01 测试：素材风格标签（项目素材/知识库图片）、添加/查询/检索/删除、来源与许可
 * 用法：node tools/stage-e-tags-tests.mjs（测试库；结束后清理）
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
const tags = require('../backend/services/assetTagService');
const USER = 'stage-e-tags-user';
let projectId = null;

async function cleanup() {
  await db.query('DELETE FROM kbit_asset_tags WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_assets WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'E01 风格标签项目')", [USER]);
    projectId = p.insertId;
    const [media] = await db.query(
      "INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, '/api/upload/studio/e01-test.jpg', 'text-to-image', '现代庭院住宅', 'test')",
      [USER, projectId]
    );
    const [src] = await db.query(
      "INSERT INTO kbit_knowledge_sources (user_id, project_id, name, kind, mime, size_bytes, status, chunk_count) VALUES (?, ?, 'E01 知识图片源', 'images', 'image/jpeg', 0, 'ready', 0)",
      [USER, projectId]
    );
    const [ka] = await db.query(
      "INSERT INTO kbit_knowledge_assets (user_id, source_id, path, name, mime, size_bytes, caption) VALUES (?, ?, '/tmp/e01-case.jpg', 'E01 案例图片', 'image/jpeg', 100, '庭院案例')",
      [USER, src.insertId]
    );

    const assets = await tags.listTaggingAssets(USER, projectId);
    check('可标注素材列表包含项目素材与知识图片', assets.length === 2 && assets.some((a) => a.assetType === 'project_media') && assets.some((a) => a.assetType === 'knowledge_asset'));

    const t1 = await tags.addTag(USER, { assetType: 'project_media', assetId: media.insertId, tagGroup: 'style', tag: '现代', license: 'CC-BY', note: '试点标注' });
    check('添加风格标签并记录许可/备注', t1.tagGroup === 'style' && t1.tag === '现代' && t1.license === 'CC-BY' && t1.source === 'human');
    await tags.addTag(USER, { assetType: 'project_media', assetId: media.insertId, tagGroup: 'space', tag: '庭院' });
    await tags.addTag(USER, { assetType: 'knowledge_asset', assetId: ka.insertId, tagGroup: 'material', tag: '木格栅' });

    const listed = await tags.listTags(USER, 'project_media', media.insertId);
    check('按素材列出标签', listed.length === 2 && listed.some((t) => t.tag === '庭院'));
    const found = await tags.searchByTags(USER, { tagGroup: 'style', tag: '现代', projectId });
    check('按标签组+标签检索素材', found.length === 1 && found[0].asset.assetType === 'project_media' && found[0].asset.projectId === projectId);
    const none = await tags.searchByTags(USER, { tagGroup: 'scene', tag: '海边', projectId });
    check('无匹配标签返回空', none.length === 0);
    const all = await tags.searchByTags(USER, { projectId });
    check('按项目列出所有已标注素材', all.length === 2);

    let invalid = null;
    try { await tags.addTag(USER, { assetType: 'project_media', assetId: media.insertId, tagGroup: 'color', tag: '红色' }); } catch (err) { invalid = err; }
    check('非法标签组被拒绝', invalid?.code === 'VALIDATION_FAILED');

    await tags.removeTag(USER, t1.id);
    const after = await tags.searchByTags(USER, { tagGroup: 'style', tag: '现代', projectId });
    check('删除标签后检索不再命中', after.length === 0);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nE-01（风格标签）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
