#!/usr/bin/env node
/**
 * F-01A-02 测试：visual 主视觉生成 → project_media + artifact 版本 + 标签；失败抛 IMAGE_FAILED
 * 使用 stub mediaService.generate，不调用外部图片服务。
 * 用法：node tools/f01a-media-tests.mjs（测试库；结束后清理）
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
let userId = ''; let projectId = null;
let calls = 0; let shouldFail = false;

(async () => {
  try {
    await db.query("DELETE FROM kbit_users WHERE email = 'f01a-media@test.local'");
    const [u] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01a-media@test.local', 'f01a-media', 'x']);
    userId = String(u.insertId);
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name, design_conditions) VALUES (?, 'F01A 视觉测试项目', '现代住宅，坡屋顶，钢木石')", [userId]);
    projectId = p.insertId;

    const media = require('../backend/services/mediaService');
    media.generate = async (uid, opts) => {
      calls += 1;
      if (shouldFail) throw Object.assign(new Error('provider down'), { code: 'IMAGE_FAILED' });
      const url = `/api/upload/studio/f01a-test-${projectId}.jpg`;
      await db.query('INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, ?, ?, ?, ?)', [uid, opts.projectId, url, opts.operation, opts.prompt, 'stub']);
      return { provider: 'stub', urls: [url] };
    };
    const visual = require('../backend/services/visualMediaService');
    const text = await visual.buildVisualBoard({ userId, project: { id: projectId, name: 'F01A 视觉测试项目', design_conditions: '现代住宅，坡屋顶，钢木石' }, item: { kind: 'visual' }, params: {} });
    check('生成主视觉文本含来源与 URL', text.includes('stub') && text.includes('/api/upload/studio/f01a-test-'));
    const [mediaRows] = await db.query('SELECT id, artifact_version_id FROM kbit_project_media WHERE project_id = ? AND user_id = ?', [projectId, userId]);
    check('图片写入 project_media 且关联 artifact 版本', mediaRows.length === 1 && Number(mediaRows[0].artifact_version_id) > 0, JSON.stringify(mediaRows));
    const [tags] = await db.query('SELECT tag FROM kbit_asset_tags WHERE user_id = ? AND asset_type = ? AND asset_id = ?', [userId, 'project_media', mediaRows[0].id]);
    check('图片打上概念方案标签', tags.some((t) => t.tag === '概念方案'));
    const [arts] = await db.query('SELECT id, project_id, kind FROM kbit_artifacts WHERE project_id = ? AND user_id = ?', [projectId, userId]);
    check('artifact 与项目关联', arts.length === 1 && Number(arts[0].project_id) === Number(projectId));

    shouldFail = true;
    let err = null;
    try { await visual.buildVisualBoard({ userId, project: { id: projectId, name: 'F01A 视觉测试项目' }, item: {}, params: {} }); } catch (e) { err = e; }
    check('图片服务失败时抛 IMAGE_FAILED', err?.code === 'IMAGE_FAILED');
    check('调用次数（成功 1 + 失败 1）', calls === 2);

    await db.query('DELETE FROM kbit_asset_tags WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_artifact_links WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_artifact_versions WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_artifacts WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_media_usage WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
    await db.query('DELETE FROM kbit_users WHERE id = ?', [userId]);
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
  }
  console.log(`\nF-01A-02（主视觉图片生成）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
