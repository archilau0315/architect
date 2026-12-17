#!/usr/bin/env node
/**
 * E-02 测试：素材来源与版本（media 回填、追加版本不覆盖、adopt、来源链接）
 * 用法：node tools/stage-e-assets-tests.mjs（测试库；结束后清理）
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
const artifacts = require('../backend/services/artifactService');
const USER = 'stage-e-assets-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_artifact_links WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_artifact_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_artifacts WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'E02 素材版本项目')", [USER]);
    const projectId = p.insertId;
    const [media] = await db.query(
      "INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, '/api/upload/studio/e02-img.jpg', 'text-to-image', '现代庭院住宅效果图', 'pollinations')",
      [USER, projectId]
    );

    const list = await artifacts.listArtifacts(USER, projectId);
    check('首次列出自动为新素材补建 artifact 版本', list.length === 1 && list[0].versionCount === 1 && list[0].versions[0].provider === 'pollinations');
    const [mediaAfter] = await db.query('SELECT artifact_version_id FROM kbit_project_media WHERE id = ?', [media.insertId]);
    check('project_media 关联 artifact_version_id', Number(mediaAfter[0].artifact_version_id) > 0);
    const artifactId = list[0].id;

    const v2 = await artifacts.addVersion(USER, artifactId, { fileUrl: '/api/upload/studio/e02-img-v2.jpg', prompt: '第二版效果图', provider: 'agnes', model: 'agnes-image' });
    const detail2 = await artifacts.getArtifact(USER, artifactId);
    check('追加版本不覆盖旧版本', detail2.versions.length === 2);
    check('新版本成为 current 且 adopted', detail2.currentVersion === 2 && detail2.versions.find((v) => v.version === 2).adopted === true && detail2.versions.find((v) => v.version === 1).adopted === false);
    check('旧版本与来源仍保留', detail2.versions.some((v) => v.version === 1 && v.fileUrl.includes('e02-img.jpg')) && detail2.versions.some((v) => v.version === 2 && v.provider === 'agnes'));
    const links = await artifacts.addLink(USER, v2.id, { refType: 'task_run', refId: 123, note: '来自任务运行' });
    const detail3 = await artifacts.getArtifact(USER, artifactId);
    check('版本可挂来源链接', links.id > 0 && detail3.versions.find((v) => v.id === v2.id).links.some((l) => l.refType === 'task_run' && l.refId === 123));

    const adopted = await artifacts.adoptVersion(USER, detail3.versions.find((v) => v.version === 1).id);
    check('切回旧版本不删除新版本', adopted.currentVersion === 1 && adopted.versions.length === 2 && adopted.versions.find((v) => v.version === 1).adopted === true);

    const manual = await artifacts.createArtifact(USER, { projectId, kind: 'image', title: '手动素材', fileUrl: '/api/upload/studio/e02-manual.jpg', prompt: '手动创建', provider: 'upload' });
    check('可手动创建素材版本', manual.currentVersion === 1 && manual.versions.length === 1);
    const [all] = await db.query('SELECT COUNT(*) AS n FROM kbit_artifacts WHERE user_id = ?', [USER]);
    check('媒体回填与手动素材共存', Number(all[0].n) === 2);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nE-02（素材来源与版本）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
