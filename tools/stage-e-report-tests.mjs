#!/usr/bin/env node
/**
 * E-03 测试：汇报装配、局部修改新版本、版本比较、离线包（含来源/许可 manifest）
 * 用法：node tools/stage-e-report-tests.mjs（测试库；结束后清理文件/数据）
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(testsDir, '..');
require('../backend/node_modules/dotenv').config({ path: path.join(rootDir, 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const reports = require('../backend/services/reportService');
const { STUDIO_DIR } = require('../backend/services/studioAssets');
const USER = 'stage-e-report-user';
let projectId = null;
const files = [];

async function cleanup() {
  await db.query('DELETE FROM kbit_report_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_asset_tags WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverable_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverable_versions WHERE user_id = ?', [USER]).catch(() => {});
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverables WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_design_brief_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_directions WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_assets WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
  for (const f of files) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {} }
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'E03 汇报项目')", [USER]);
    projectId = p.insertId;
    const [b] = await db.query("INSERT INTO kbit_design_briefs (user_id, project_id, status, current_version) VALUES (?, ?, 'locked', 1)", [USER, projectId]);
    await db.query("INSERT INTO kbit_design_brief_versions (brief_id, project_id, user_id, version, content_json, status) VALUES (?, ?, ?, 1, ?, 'confirmed')", [b.insertId, projectId, USER, JSON.stringify({ fields: { totalArea: { label: '总建筑面积', value: 480, unit: '㎡' }, siteArea: { label: '用地面积', value: 560, unit: '㎡' } } })]);
    await db.query("INSERT INTO kbit_directions (user_id, project_id, title, summary, payload_json, status) VALUES (?, ?, '方向A', '概念方向', '{}', 'approved')", [USER, projectId]);
    const [plan] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'E03 任务单', 'approved')", [USER, projectId]);
    await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 1, 'review', '校核任务', '校核', 'done', 'passed', ?)", [plan.insertId, USER, JSON.stringify({ text: '任务书响应：满足；偏差：无；待确认：层高' })]);
    await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 2, 'review', '校核任务', '校核', 'done', 'passed', ?)", [plan.insertId, USER, JSON.stringify({ text: '去重保留最新输出' })]);
    const deliverableFile = `e03-deliverable-${Date.now()}.html`;
    fs.writeFileSync(path.join(STUDIO_DIR, deliverableFile), '<html><body>E03 deliverable</body></html>');
    files.push(path.join(STUDIO_DIR, deliverableFile));
    const deliverableUrl = `/api/upload/studio/${deliverableFile}`;
    await db.query("INSERT INTO kbit_deliverable_versions (user_id, project_id, task_plan_id, title, formats_json, version, status, manifest_json, file_url) VALUES (?, ?, ?, 'E03 交付', ?, 1, 'draft', '{}', ?)", [USER, projectId, plan.insertId, JSON.stringify(['html']), deliverableUrl]);
    const imageFile = `e03-image-${Date.now()}.jpg`;
    fs.writeFileSync(path.join(STUDIO_DIR, imageFile), Buffer.from('fake-jpg-for-report-test'));
    files.push(path.join(STUDIO_DIR, imageFile));
    await db.query("INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, ?, 'text-to-image', 'E03 效果图', 'test')", [USER, projectId, `/api/upload/studio/${imageFile}`]);
    const [src] = await db.query("INSERT INTO kbit_knowledge_sources (user_id, project_id, name, kind, mime, size_bytes, status, chunk_count) VALUES (?, ?, '场地资料', 'file', 'text/markdown', 10, 'ready', 1)", [USER, projectId]);
    const [asset] = await db.query("INSERT INTO kbit_knowledge_assets (user_id, source_id, path, name, mime, size_bytes, caption) VALUES (?, ?, '/tmp/e03.jpg', 'E03 图片', 'image/jpeg', 100, '场地')", [USER, src.insertId]);
    await db.query("INSERT INTO kbit_asset_tags (user_id, project_id, asset_type, asset_id, tag_group, tag, license) VALUES (?, ?, 'knowledge_asset', ?, 'style', '现代', 'CC-BY')", [USER, projectId, asset.insertId]);

    const v1 = await reports.assembleReport(USER, projectId, { title: 'E03 汇报' });
    check('装配生成版本 1 与 HTML 文件', v1.version === 1 && Boolean(v1.fileUrl));
    files.push(path.join(STUDIO_DIR, path.basename(String(v1.fileUrl).split('?')[0])));
    check('HTML 文件真实存在', fs.existsSync(files[files.length - 1]));
    const reportHtml = fs.readFileSync(files[files.length - 1], 'utf8');
    check('汇报 HTML 嵌入项目图片', reportHtml.includes('<img') && reportHtml.includes(imageFile));
    check('汇报 HTML 显示交付卡片与链接', reportHtml.includes('E03 交付') && reportHtml.includes('打开/下载'));
    const keys = v1.content.sections.map((s) => s.key);
    check('章节包含 Brief/方向/任务/交付/素材/来源', ['brief', 'directions', 'tasks', 'deliverables', 'assets', 'sources'].every((k) => keys.includes(k)));
    check('装配内容包含 Brief 面积与来源许可', v1.content.sections.find((s) => s.key === 'brief').content.includes('480') && v1.content.licenses.length === 1);
    const tasksSection = v1.content.sections.find((s) => s.key === 'tasks').content;
    check('汇报任务章节按类型+标题去重并保留最新输出', tasksSection.includes('按类型+标题去重') && (tasksSection.match(/\[review\] 校核任务/g) || []).length === 1 && tasksSection.includes('去重保留最新输出'));

    const v2 = await reports.updateSection(USER, v1.id, { section: 'tasks', content: '【人工修改】任务章节已复核' });
    check('局部修改生成新版本', v2.version === 2 && v2.id !== v1.id && v2.content.sections.find((s) => s.key === 'tasks').content.includes('人工修改'));
    files.push(path.join(STUDIO_DIR, path.basename(String(v2.fileUrl).split('?')[0])));
    const list = await reports.listReports(USER, projectId);
    check('汇报版本列表', list.length === 2 && list[0].version === 2);

    const diff = await reports.compareReports(USER, projectId, 1, 2);
    check('版本比较识别改动章节', diff.changed === true && diff.changes.some((c) => c.key === 'tasks' && c.status === 'changed'));

    const exp = await reports.exportReportZip(USER, v2.id);
    check('离线包包含报告与 manifest（含图片）', exp.files >= 4 && Boolean(exp.url));
    files.push(path.join(STUDIO_DIR, path.basename(String(exp.url).split('?')[0])));
    check('离线包文件存在', fs.existsSync(files[files.length - 1]));
    check('manifest 含来源/许可/交付/图片', exp.manifest.sources.length === 1 && exp.manifest.licenses.length === 1 && exp.manifest.deliverables.length === 1 && exp.manifest.images.length === 1);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nE-03（汇报装配与离线包）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
