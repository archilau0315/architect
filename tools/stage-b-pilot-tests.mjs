#!/usr/bin/env node
/**
 * Stage B-09 试点验收（测试库链路，外部调用为模拟记录）：
 * 项目资料 -> 设计 Brief -> G1 -> 方向 -> G2 -> TaskRun -> 数据外发同意 -> 交付版本 -> G3
 * 用法：node tools/stage-b-pilot-tests.mjs
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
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
const briefService = require('../backend/services/briefService');
const taskRuns = require('../backend/services/taskRunService');
const egress = require('../backend/services/egressGateway');
const delivery = require('../backend/services/deliveryService');

const USER = 'stageb-pilot-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_consents WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_model_calls WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverable_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverables WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_dependencies WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_directions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  const [briefs] = await db.query('SELECT id FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  for (const row of briefs) {
    await db.query('DELETE FROM kbit_design_brief_versions WHERE brief_id = ?', [row.id]);
    await db.query('DELETE FROM kbit_design_briefs WHERE id = ?', [row.id]);
  }
  await db.query('DELETE FROM kbit_knowledge_chunks WHERE source_id IN (SELECT id FROM kbit_knowledge_sources WHERE user_id = ?)', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [[dbRow]] = await db.query('SELECT DATABASE() AS d');
    check('使用测试库', dbRow.d === TEST_DB, dbRow.d);

    // 1) 项目资料（设计条件 + 知识来源）
    const [p] = await db.query(
      'INSERT INTO kbit_studio_projects (user_id, name, design_conditions, site_analysis, site_params) VALUES (?, ?, ?, ?, ?)',
      [USER, 'B09 试点项目', '总建筑面积 480 平方米，三层，6间卧室，5个卫生间，双车位，地块 20m × 28m，用地面积 560 平方米，高差 2.5 米', '南向景观，北侧道路。', JSON.stringify({})]
    );
    const projectId = p.insertId;
    for (const name of ['品牌手册.md', '场地资料.md']) {
      await db.query('INSERT INTO kbit_knowledge_sources (user_id, project_id, name, kind) VALUES (?, ?, ?, ?)', [USER, projectId, name, 'file']);
    }

    // 2) Brief -> G1
    await designBrief.createDraft(USER, projectId);
    let briefState = await designBrief.getBriefState(USER, projectId);
    const briefId = briefState.brief.id;
    await designBrief.confirmBrief(USER, briefId, { expectedVersion: briefState.currentVersion.version });
    check('G1：设计 Brief 已确认锁定', (await designBrief.isG1Approved(USER, projectId)) === true);

    // 3) 门禁：G2 前任务不可执行
    const [plan] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status, design_brief_version_id) VALUES (?, ?, 'B09 试点任务单', 'none', ?)", [USER, projectId, briefState.currentVersion.id]);
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'slides', '试点任务', '生成方案要点', 'todo', 'none')", [plan.insertId, USER]);
    process.env.STUDIO_V2_DESIGN_BRIEF = 'true';
    let g2Blocked = null;
    try { await taskRuns.startTaskRun(USER, item.insertId, { providerKey: 'local', model: 'local' }); } catch (err) { g2Blocked = err; }
    check('G2 前 TaskRun 被拦截', g2Blocked?.code === 'GATE_PENDING' && g2Blocked?.details?.gate === 'g2');

    // 4) 方向 -> G2
    let dirState = await directions.generateDirections(USER, projectId);
    check('生成 3 个并列方向', dirState.directions.length === 3);
    dirState = await directions.selectDirection(USER, dirState.directions[0].id);
    check('G2：方向已确认', dirState.g2.approved === true);

    // 5) TaskRun
    let runResult = await taskRuns.startTaskRun(USER, item.insertId, { providerKey: 'local', model: 'local' });
    check('TaskRun 执行成功（G1/G2 放行）', runResult.run.status === 'succeeded');
    delete process.env.STUDIO_V2_DESIGN_BRIEF;
    await db.query("UPDATE kbit_brief_items SET status = 'done', review_status = 'passed' WHERE id = ?", [item.insertId]);

    // 6) 合规外发：预览 -> 同意 -> 放行；撤销后拒绝（外部模型调用为模拟记录）
    process.env.STUDIO_V2_EGRESS_GATEWAY = 'true';
    const scopeSummary = { operation: 'text-to-image', promptChars: 24, promptHash: 'pilothash' };
    const preview = await egress.previewConsent(USER, { projectId, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary, isFreeEndpoint: false, feeEstimate: 0.2, currency: 'CNY' });
    check('外发前预览：需同意并带项目上下文', preview.required === true && Number(preview.projectId) === projectId);
    const consent = await egress.createConsent(USER, { projectId, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary, decision: 'grant', ttlMinutes: 60, feeEstimate: 0.2, currency: 'CNY' });
    const allowed = await egress.assertEgress(USER, { projectId, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary });
    check('有同意时调用放行', allowed.allowed === true && allowed.mode === 'consent');
    const callId = await egress.startModelCall(USER, { projectId, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', consentId: consent.id, inputSummary: scopeSummary });
    await egress.finishModelCall(callId, { status: 'succeeded', outputRef: { kind: 'pilot_image', simulated: true } });
    await egress.revokeConsent(USER, consent.id);
    let revokedBlocked = null;
    try { await egress.assertEgress(USER, { projectId, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary }); } catch (err) { revokedBlocked = err; }
    check('撤销同意后再次调用被拒绝', revokedBlocked?.code === 'CONSENT_REQUIRED');
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;

    // 7) 交付版本 + G3
    const [d] = await db.query(
      "INSERT INTO kbit_deliverables (user_id, brief_id, item_id, title, type, file_url, version) VALUES (?, ?, ?, 'B09 试点交付', 'pptx', '/api/upload/studio/pilot.pptx', 1)",
      [USER, plan.insertId, item.insertId]
    );
    await delivery.recordDeliverableVersion(
      { id: d.insertId, user_id: USER, brief_id: plan.insertId, item_id: item.insertId, title: 'B09 试点交付', type: 'pptx', file_url: '/api/upload/studio/pilot.pptx', version: 1 },
      projectId
    );
    let deliveryState = await delivery.getDeliveryState(USER, projectId);
    check('交付版本为草稿并记录来源', deliveryState.versions.length === 1 && deliveryState.versions[0].status === 'draft' && deliveryState.versions[0].manifest.knowledgeSourceCount === 2 && deliveryState.versions[0].manifest.modelCallCount === 1);
    check('G3 前交付保持草稿', deliveryState.g3.approved === false);
    deliveryState = await delivery.approveG3(USER, projectId, { comment: '试点 G3 通过' });
    check('G3 通过且版本 final', deliveryState.g3.approved === true && deliveryState.versions.every((v) => v.status === 'final'));

    // 8) 收尾检查：审核/审计记录齐全
    const [reviews] = await db.query("SELECT gate FROM kbit_reviews WHERE user_id = ? AND project_id = ? AND status = 'approved'", [USER, projectId]);
    const gates = new Set(reviews.map((r) => r.gate));
    check('G1/G2/G3 审核记录齐全', gates.has('g1') && gates.has('g2') && gates.has('g3'));
    const [audits] = await db.query("SELECT COUNT(*) AS n FROM kbit_audit_logs WHERE user_id = ? AND project_id = ?", [USER, projectId]);
    check('审计日志已记录', Number(audits[0].n) >= 5);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    delete process.env.STUDIO_V2_DESIGN_BRIEF;
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-09 试点链路：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
