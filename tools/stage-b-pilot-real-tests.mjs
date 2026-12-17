#!/usr/bin/env node
/**
 * Stage B-09 真实试点（测试库）：
 * 真实导入 site.pdf + knowlage，G1 -> G2 -> TaskRun -> 真实外发图片（需同意）-> 真实 PPTX/HTML -> G3
 * 用法：node tools/stage-b-pilot-real-tests.mjs
 * 注意：会真实调用外部免费图像端点并写入 uploads/studio；结束后删除测试行与生成文件。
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

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const designBrief = require('../backend/services/designBriefService');
const directions = require('../backend/services/directionService');
const taskRuns = require('../backend/services/taskRunService');
const knowledge = require('../backend/services/knowledgeService');
const media = require('../backend/services/mediaService');
const egress = require('../backend/services/egressGateway');
const deliverableService = require('../backend/services/deliverableService');
const delivery = require('../backend/services/deliveryService');

const USER = 'stageb-pilot-real-user';
const generatedFiles = [];

function fileForUrl(url) {
  if (!url) return null;
  const base = path.basename(String(url).split('?')[0]);
  return path.join(rootDir, 'backend', 'uploads', 'studio', base);
}

async function cleanup() {
  for (const file of generatedFiles) {
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch {}
  }
  for (const table of ['kbit_consents', 'kbit_model_calls', 'kbit_jobs', 'kbit_deliverable_versions', 'kbit_deliverables', 'kbit_task_runs', 'kbit_task_dependencies', 'kbit_directions', 'kbit_reviews', 'kbit_audit_logs']) {
    await db.query(`DELETE FROM ${table} WHERE user_id = ?`, [USER]);
  }
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  const [briefs] = await db.query('SELECT id FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  for (const row of briefs) {
    await db.query('DELETE FROM kbit_design_brief_versions WHERE brief_id = ?', [row.id]);
    await db.query('DELETE FROM kbit_design_briefs WHERE id = ?', [row.id]);
  }
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_media_usage WHERE user_id = ?', [USER]);
  try { await db.query('DELETE FROM kbit_knowledge_chunks WHERE source_id IN (SELECT id FROM kbit_knowledge_sources WHERE user_id = ?)', [USER]); } catch {}
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [[dbRow]] = await db.query('SELECT DATABASE() AS d');
    check('使用测试库', dbRow.d === TEST_DB, dbRow.d);

    // 1) 真实项目资料：site.pdf + knowlage 5 个 md
    const [p] = await db.query(
      'INSERT INTO kbit_studio_projects (user_id, name, design_conditions, site_analysis, site_params) VALUES (?, ?, ?, ?, ?)',
      [USER, 'B09 真实试点项目', '总建筑面积 500 平方米，三层，6间卧室，5个卫生间，双车位，地块 20m × 28m，用地面积 560 平方米，高差 2.5 米', '南向景观，北侧道路。', JSON.stringify({})]
    );
    const projectId = p.insertId;
    const pdfBuffer = fs.readFileSync('E:\\test\\project001\\site.pdf');
    await knowledge.ingestFile({ userId: USER, projectId, buffer: pdfBuffer, filename: 'site.pdf', mime: 'application/pdf' });
    const knowDir = 'E:\\test\\knowlage';
    for (const name of fs.readdirSync(knowDir).filter((n) => /\.md$/i.test(n))) {
      await knowledge.ingestFile({ userId: USER, projectId, buffer: fs.readFileSync(path.join(knowDir, name)), filename: name, mime: 'text/markdown' });
    }
    const [sources] = await db.query('SELECT COUNT(*) AS n FROM kbit_knowledge_sources WHERE user_id = ? AND project_id = ?', [USER, projectId]);
    check('真实导入 site.pdf 与 knowlage（6 份资料）', Number(sources[0].n) === 6, `${sources[0].n} 份`);

    // 2) Brief -> G1 -> Directions -> G2
    process.env.STUDIO_V2_DESIGN_BRIEF = 'true';
    await designBrief.createDraft(USER, projectId);
    let briefState = await designBrief.getBriefState(USER, projectId);
    await designBrief.confirmBrief(USER, briefState.brief.id, { expectedVersion: briefState.currentVersion.version });
    check('G1 确认', (await designBrief.isG1Approved(USER, projectId)) === true);
    let dirState = await directions.generateDirections(USER, projectId);
    check('生成 3 个方向', dirState.directions.length === 3);
    dirState = await directions.selectDirection(USER, dirState.directions[0].id);
    check('G2 选定方向', dirState.g2.approved === true);

    // 3) TaskRun（本地同步任务）
    const [plan] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status, design_brief_version_id) VALUES (?, ?, 'B09 真实试点任务单', 'approved', ?)", [USER, projectId, briefState.currentVersion.id]);
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'slides', '真实试点任务', '根据项目资料生成方案要点', 'todo', 'none')", [plan.insertId, USER]);
    const runResult = await taskRuns.startTaskRun(USER, item.insertId, { providerKey: 'local', model: 'local' });
    check('TaskRun 成功', runResult.run.status === 'succeeded');
    await db.query("UPDATE kbit_brief_items SET status = 'done', review_status = 'passed' WHERE id = ?", [item.insertId]);
    delete process.env.STUDIO_V2_DESIGN_BRIEF;

    // 4) 真实外发图片（网关开启，按 428 预览创建同意后重试）
    process.env.STUDIO_V2_EGRESS_GATEWAY = 'true';
    const input = {
      operation: 'text-to-image',
      prompt: '现代三层住宅，白色质感涂料，木饰面，南向庭院，建筑概念示意，白天',
      size: '1024x576',
      n: 1,
      projectId
    };
    let imageResult = null;
    for (let attempt = 0; attempt < 4 && !imageResult; attempt += 1) {
      try {
        imageResult = await media.generate(USER, input);
      } catch (err) {
        if (err.code === 'CONSENT_REQUIRED' && err.details && err.details.projectId) {
          console.log('CONSENT_PREVIEW', JSON.stringify({ provider: err.details.provider, model: err.details.model, scope: err.details.scopeSummary }));
          await egress.createConsent(USER, {
            projectId,
            purpose: err.details.purpose,
            provider: err.details.provider,
            model: err.details.model,
            scopeSummary: err.details.scopeSummary || {},
            dataSummary: err.details.dataSummary || {},
            isFreeEndpoint: Boolean(err.details.isFreeEndpoint),
            feeEstimate: err.details.feeEstimate ?? null,
            currency: err.details.currency || 'CNY',
            decision: 'grant',
            ttlMinutes: 60
          });
        } else {
          throw err;
        }
      }
    }
    if (!imageResult) throw new Error('图像生成在所有已同意通道尝试后仍失败');
    const imageUrl = imageResult?.urls?.[0] || imageResult?.url || '';
    const imageFile = fileForUrl(imageUrl);
    if (imageFile) generatedFiles.push(imageFile);
    check('真实图片外发成功（同意后重试）', Boolean(imageUrl) && Boolean(imageFile) && fs.existsSync(imageFile));
    const [mediaRows] = await db.query('SELECT COUNT(*) AS n FROM kbit_project_media WHERE user_id = ? AND project_id = ?', [USER, projectId]);
    check('图片已写入项目素材库', Number(mediaRows[0].n) >= 1);
    const [calls] = await db.query("SELECT COUNT(*) AS n FROM kbit_model_calls WHERE user_id = ? AND project_id = ? AND purpose = 'image' AND status = 'succeeded'", [USER, projectId]);
    check('模型调用记录已落库', Number(calls[0].n) >= 1);

    // 5) 真实 PPTX + HTML 交付物
    const pptx = await deliverableService.createFromItem(USER, item.insertId, 'pptx');
    const [[itemRow]] = await db.query('SELECT output_json FROM kbit_brief_items WHERE id = ?', [item.insertId]);
    const itemText = JSON.parse(itemRow.output_json || '{}').text || '';
    const html = await deliverableService.createFromItem(USER, item.insertId, 'html', {
      content: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>B09 试点</title></head><body><h1>B09 试点交付</h1><pre>${String(itemText).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre></body></html>`
    });
    const pptxFile = fileForUrl(pptx.fileUrl);
    const htmlFile = fileForUrl(html.fileUrl);
    if (pptxFile) generatedFiles.push(pptxFile);
    if (htmlFile) generatedFiles.push(htmlFile);
    check('真实 PPTX 文件生成', fs.existsSync(pptxFile), pptx.fileUrl);
    check('真实 HTML 文件生成', fs.existsSync(htmlFile), html.fileUrl);

    // 6) 交付版本 + G3
    let deliveryState = await delivery.getDeliveryState(USER, projectId);
    check('交付版本为 2 个草稿', deliveryState.versions.length === 2 && deliveryState.versions.every((v) => v.status === 'draft'));
    const manifestVersion = deliveryState.versions[0];
    check('manifest 记录真实来源与模型调用', manifestVersion.manifest.knowledgeSourceCount === 6 && manifestVersion.manifest.modelCallCount >= 1, JSON.stringify(manifestVersion.manifest));
    deliveryState = await delivery.approveG3(USER, projectId, { comment: '真实试点 G3' });
    check('G3 通过，2 个版本 final', deliveryState.g3.approved === true && deliveryState.versions.every((v) => v.status === 'final'));
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    delete process.env.STUDIO_V2_DESIGN_BRIEF;
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-09 真实试点（测试库）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
