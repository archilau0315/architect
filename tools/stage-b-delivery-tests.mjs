#!/usr/bin/env node
/**
 * Stage B-08 测试：交付版本追加、不覆盖旧版、manifest、G3 审批/失效/重批、权限与审计
 * 用法：node tools/stage-b-delivery-tests.mjs（强制测试库，临时数据结束时清理）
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
const delivery = require('../backend/services/deliveryService');
const USER = 'stageb-delivery-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_deliverable_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_model_calls WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverables WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query('INSERT INTO kbit_studio_projects (user_id, name, design_conditions) VALUES (?, ?, ?)', [USER, 'B08 交付测试项目', '建筑面积 300 平方米']);
    const projectId = p.insertId;
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'B08 任务单', 'approved')", [USER, projectId]);
    const [i] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'task', '交付任务', '生成', 'done', 'passed')", [b.insertId, USER]);
    await db.query('INSERT INTO kbit_knowledge_sources (user_id, project_id, name, kind) VALUES (?, ?, ?, ?)', [USER, projectId, '知识A', 'file']);
    await db.query("INSERT INTO kbit_model_calls (user_id, project_id, purpose, provider, model, status) VALUES (?, ?, 'chat', 'openrouter', 'openrouter/free', 'succeeded')", [USER, projectId]);

    const makeDeliverable = async (title, version) => {
      const [d] = await db.query(
        "INSERT INTO kbit_deliverables (user_id, brief_id, item_id, title, type, file_url, version) VALUES (?, ?, ?, ?, 'pptx', ?, ?)",
        [USER, b.insertId, i.insertId, title, `/api/upload/studio/${title}-v${version}.pptx`, version]
      );
      return { id: d.insertId, user_id: USER, brief_id: b.insertId, item_id: i.insertId, title, type: 'pptx', file_url: `/api/upload/studio/${title}-v${version}.pptx`, version };
    };

    let state = await delivery.getDeliveryState(USER, projectId);
    check('初始无交付版本、G3 未通过', state.versions.length === 0 && state.g3.approved === false);

    const d1 = await makeDeliverable('方案A', 1);
    const v1Id = await delivery.recordDeliverableVersion(d1, projectId);
    state = await delivery.getDeliveryState(USER, projectId);
    check('记录 v1 草稿', state.versions.length === 1 && state.versions[0].status === 'draft' && state.g3.pendingDraftCount === 1);
    check('manifest 记录来源与模型调用', state.versions[0].manifest.knowledgeSourceCount === 1 && state.versions[0].manifest.modelCallCount === 1);
    let exportBlocked = false;
    try { await delivery.assertExportAllowed(USER, projectId); } catch (err) { exportBlocked = err.code === 'G3_REQUIRED'; }
    check('G3 前导出被拦截', exportBlocked === true);

    const d2 = await makeDeliverable('方案A', 2);
    const v2Id = await delivery.recordDeliverableVersion(d2, projectId);
    state = await delivery.getDeliveryState(USER, projectId);
    check('新版本追加、旧版保留', state.versions.length === 2 && state.versions.some((v) => v.id === v1Id && v.status === 'draft') && state.versions.some((v) => v.id === v2Id && v.version === 2));

    state = await delivery.approveG3(USER, projectId, { versionIds: [v1Id], comment: '仅确认 v1' });
    check('只批准部分版本时其余仍为草稿', state.versions.find((v) => v.id === v1Id).status === 'final' && state.versions.find((v) => v.id === v2Id).status === 'draft');
    check('仍有草稿时 G3 不算通过', state.g3.approved === false && state.g3.pendingDraftCount === 1);
    let partialExportBlocked = false;
    try { await delivery.assertExportAllowed(USER, projectId); } catch (err) { partialExportBlocked = err.code === 'G3_REQUIRED'; }
    check('部分批准（仍有草稿）时导出仍被拦截', partialExportBlocked === true);

    state = await delivery.approveG3(USER, projectId, { comment: '全部确认' });
    check('批准全部草稿后 G3 通过', state.g3.approved === true && state.versions.every((v) => v.status === 'final'));
    let exportAllowed = false;
    try { await delivery.assertExportAllowed(USER, projectId); exportAllowed = true; } catch { exportAllowed = false; }
    check('G3 通过后允许导出', exportAllowed === true);
    const [reviews] = await db.query("SELECT * FROM kbit_reviews WHERE user_id = ? AND project_id = ? AND gate = 'g3' AND status = 'approved'", [USER, projectId]);
    check('写入 G3 审核记录', reviews.length === 2);
    const [audits] = await db.query("SELECT COUNT(*) AS n FROM kbit_audit_logs WHERE user_id = ? AND action = 'delivery.g3_approved'", [USER]);
    check('写入 G3 审计日志', Number(audits[0].n) === 2);

    let noDraft = false;
    try { await delivery.approveG3(USER, projectId, {}); } catch (err) { noDraft = err.code === 'VERSION_CONFLICT'; }
    check('无草稿时不再重复 G3', noDraft === true);

    const d3 = await makeDeliverable('方案A', 3);
    await delivery.recordDeliverableVersion(d3, projectId);
    check('新草稿产生后 G3 自动失效', (await delivery.isG3Approved(USER, projectId)) === false);
    let reblocked = false;
    try { await delivery.assertExportAllowed(USER, projectId); } catch (err) { reblocked = err.code === 'G3_REQUIRED'; }
    check('新草稿后导出再次被拦截', reblocked === true);
    state = await delivery.approveG3(USER, projectId, {});
    check('重新审批后旧版本保留且 G3 恢复', state.versions.length === 3 && state.g3.approved === true && state.versions.filter((v) => v.status === 'final').length === 3);

    let foreign = false;
    try { await delivery.approveG3(USER, projectId, { versionIds: [999999999] }); } catch (err) { foreign = err.code === 'VALIDATION_FAILED'; }
    check('拒绝不属于项目的版本', foreign === true);
    let otherUser = false;
    try { await delivery.getDeliveryState('stageb-other-user', projectId); } catch (err) { otherUser = err.code === 'PROJECT_NOT_FOUND'; }
    check('其他用户无法读取该项目交付', otherUser === true);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-08：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
