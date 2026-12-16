#!/usr/bin/env node
/**
 * Stage B-03 测试：方向候选生成、比较字段、G2 选定/否决/归档/重选、Brief 版本绑定、G2 门禁
 * 用法：node tools/stage-b-direction-tests.mjs
 * 强制连接测试库（默认 kbitai0302_test_stageb），临时项目结束时清理。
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

const USER = 'stageb-direction-user';
let projectId = null;
let briefId = null;
let data = null;

async function cleanup() {
  await db.query('DELETE FROM kbit_directions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  const [briefs] = await db.query('SELECT id FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  for (const row of briefs) await db.query('DELETE FROM kbit_design_brief_versions WHERE brief_id = ?', [row.id]);
  await db.query('DELETE FROM kbit_design_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [inserted] = await db.query(
      'INSERT INTO kbit_studio_projects (user_id, name, design_conditions, site_analysis, site_params) VALUES (?, ?, ?, ?, ?)',
      [USER, 'B03 方向测试项目', '总建筑面积 520 平方米，三层，7间卧室，6个卫生间，双车位，地块 22m × 30m，用地面积 660 平方米，高差 3 米，±0.00 相对标高 4.2m', '南向景观面，北侧道路。', JSON.stringify({})]
    );
    projectId = inserted.insertId;

    await designBrief.createDraft(USER, projectId);
    let state = await designBrief.confirmBrief(USER, (await designBrief.getBriefState(USER, projectId)).brief.id);
    briefId = state.brief.id;

    // 初始 / 门禁
    let initial = await directions.listState(USER, projectId);
    check('初始无方向且 G2 未通过', initial.directions.length === 0 && initial.g2.approved === false);
    let blocked = false;
    try { await directions.assertG2(USER, projectId); } catch (err) { blocked = err.code === 'GATE_PENDING' && err.details?.gate === 'g2'; }
    check('未选定方向时 G2 门禁拒绝', blocked === true);

    // 生成方向
    state = await directions.generateDirections(USER, projectId);
    check('生成 3 个并列方向', state.directions.length === 3 && state.directions.every((d) => d.status === 'proposed'));
    check('方向可追溯 Brief 版本', state.directions.every((d) => d.briefVersionId === state.g2.currentBriefVersionId));
    check('方向包含比较字段', state.directions.every((d) => d.payload?.comparison && Array.isArray(d.payload?.pros)));
    check('方向引用 Brief 事实', state.directions.some((d) => Number(d.payload?.facts?.totalArea) === 520 && d.payload?.facts?.floors === 3));
    const again = await directions.generateDirections(USER, projectId);
    check('未强制生成时幂等（不重复建）', again.directions.length === 3);

    // G2 门禁接入任务执行
    const [taskPlan] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'B03 门禁任务单', 'none')", [USER, projectId]);
    const [taskItem] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'task', 'G2 门禁测试', '测试', 'todo', 'none')", [taskPlan.insertId, USER]);
    process.env.STUDIO_V2_DESIGN_BRIEF = 'true';
    let startGate = null;
    let runGate = null;
    try { await briefService.startItem(USER, taskItem.insertId); } catch (err) { startGate = err; }
    try { await briefService.runAll(USER, taskPlan.insertId); } catch (err) { runGate = err; }
    delete process.env.STUDIO_V2_DESIGN_BRIEF;
    check('G1 已过但未 G2 时 startItem 被拦截', startGate?.code === 'GATE_PENDING' && startGate?.details?.gate === 'g2');
    check('G1 已过但未 G2 时 runAll 被拦截', runGate?.code === 'GATE_PENDING' && runGate?.details?.gate === 'g2');

    // 选定 G2
    const [a, b, c] = state.directions;
    state = await directions.selectDirection(USER, a.id);
    check('选定方向后 G2 通过', state.g2.approved === true && state.g2.directionId === a.id);
    check('选定方向状态 approved', state.directions.find((d) => d.id === a.id)?.status === 'approved');
    const [g2reviews] = await db.query("SELECT * FROM kbit_reviews WHERE user_id = ? AND gate = 'g2' AND status = 'approved'", [USER]);
    check('写入 G2 审核记录', g2reviews.length === 1 && Number(g2reviews[0].target_id) === a.id);
    const [auditRows] = await db.query("SELECT id FROM kbit_audit_logs WHERE user_id = ? AND action = 'direction.selected_g2'", [USER]);
    check('写入 G2 审计日志', auditRows.length === 1);
    check('G2 通过后门禁放行', (await directions.isG2Approved(USER, projectId)) === true);

    // 重选保留历史
    state = await directions.selectDirection(USER, b.id);
    const oldA = state.directions.find((d) => d.id === a.id);
    check('重选后旧方向归档并记录 supersededBy', oldA?.status === 'archived' && oldA?.supersededBy === b.id);
    check('新方向 approved', state.directions.find((d) => d.id === b.id)?.status === 'approved');
    const [g2reviews2] = await db.query("SELECT COUNT(*) AS n FROM kbit_reviews WHERE user_id = ? AND gate = 'g2' AND status = 'approved'", [USER]);
    check('重选新增 G2 记录（历史保留）', Number(g2reviews2[0].n) === 2);

    // 否决 / 归档
    state = await directions.rejectDirection(USER, c.id);
    check('否决候选方向', state.directions.find((d) => d.id === c.id)?.status === 'rejected');
    let rejectedBlocked = false;
    try { await directions.selectDirection(USER, c.id); } catch (err) { rejectedBlocked = err.code === 'VERSION_CONFLICT'; }
    check('已否决方向不可选定', rejectedBlocked === true);
    state = await directions.selectDirection(USER, a.id);
    check('可改选历史归档方向（重选保留历史）', state.directions.find((d) => d.id === a.id)?.status === 'approved' && state.directions.find((d) => d.id === b.id)?.status === 'archived');

    // 重新生成：旧方向归档，G2 失效
    state = await directions.generateDirections(USER, projectId, { force: true });
    check('强制重新生成产生 3 个新候选', state.directions.filter((d) => d.status === 'proposed').length === 3);
    check('重新生成后旧选定方向归档、G2 失效', state.g2.approved === false && state.directions.every((d) => d.status !== 'approved'));

    // Brief 修订后 G2 需重做
    await directions.selectDirection(USER, state.directions.find((d) => d.status === 'proposed').id);
    check('重新选定后可再次通过 G2', (await directions.isG2Approved(USER, projectId)) === true);
    state = await designBrief.reviseBrief(USER, briefId);
    await designBrief.confirmBrief(USER, briefId, { expectedVersion: state.currentVersion.version });
    check('Brief 修订并重新确认 G1 后旧 G2 失效', (await directions.isG2Approved(USER, projectId)) === false);
    data = await directions.generateDirections(USER, projectId);
    check('Brief 新版本可生成新方向', data.directions.filter((d) => d.status === 'proposed').length === 3 && data.directions.filter((d) => d.status === 'proposed').every((d) => d.briefVersionId === data.g2.currentBriefVersionId));
    data = await directions.selectDirection(USER, data.directions[0].id);
    check('新版本方向选定后 G2 恢复', data.g2.approved === true && (await directions.isG2Approved(USER, projectId)) === true);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-03：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
