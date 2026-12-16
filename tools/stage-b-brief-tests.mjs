#!/usr/bin/env node
/**
 * Stage B-02 测试：设计 Brief 抽取/草稿/G1 确认/修订版本/门禁
 * 用法：node tools/stage-b-brief-tests.mjs
 * 强制连接测试库（默认 kbitai0302_test_stageb），使用临时项目并在结束时清理。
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
const service = require('../backend/services/designBriefService');
const briefService = require('../backend/services/briefService');

const USER = 'stageb-brief-user';
let projectId = null;
let briefId = null;

async function cleanupTaskPlans() {
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
}

async function cleanup() {
  await cleanupTaskPlans();
  if (briefId) {
    await db.query('DELETE FROM kbit_reviews WHERE user_id = ? AND target_type = ? AND target_id IN (SELECT id FROM kbit_design_brief_versions WHERE brief_id = ?)', [USER, 'design_brief_version', briefId]);
    await db.query('DELETE FROM kbit_design_brief_versions WHERE brief_id = ?', [briefId]);
    await db.query('DELETE FROM kbit_design_briefs WHERE id = ?', [briefId]);
  }
  if (projectId) {
    await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ? AND project_id = ?', [USER, projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
}

(async () => {
  try {
    await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
    const [orphans] = await db.query('SELECT id FROM kbit_design_briefs WHERE user_id = ?', [USER]);
    for (const row of orphans) {
      const [versions] = await db.query('SELECT id FROM kbit_design_brief_versions WHERE brief_id = ?', [row.id]);
      for (const v of versions) {
        await db.query('DELETE FROM kbit_reviews WHERE target_type = ? AND target_id = ?', ['design_brief_version', v.id]);
      }
      await db.query('DELETE FROM kbit_design_brief_versions WHERE brief_id = ?', [row.id]);
      await db.query('DELETE FROM kbit_design_briefs WHERE id = ?', [row.id]);
    }
    await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);

    const [[dbRow]] = await db.query('SELECT DATABASE() AS d');
    check('测试库连接正确', dbRow.d === TEST_DB, `${dbRow.d} != ${TEST_DB}`);

    const [inserted] = await db.query(
      'INSERT INTO kbit_studio_projects (user_id, name, design_conditions, site_analysis, site_params) VALUES (?, ?, ?, ?, ?)',
      [USER, 'B02 测试项目', '建筑面积 420 平方米，三层，6间卧室，5个卫生间，双车位，地块 18m × 25m，高差 2.4m，±0.00 相对绝对标高 3.5m', '场地南高北低，周边为住宅区。', JSON.stringify({})]
    );
    projectId = inserted.insertId;

    // 门禁接入任务执行（DESIGN_BRIEF 开关打开时，未 G1 不得调用模型）
    await cleanupTaskPlans();
    const [taskPlan] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'B02 门禁测试任务单', 'none')", [USER, projectId]);
    const [taskItem] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'task', '门禁测试任务', '测试', 'todo', 'none')", [taskPlan.insertId, USER]);
    process.env.STUDIO_V2_DESIGN_BRIEF = 'true';
    let startBlocked = false;
    let runAllBlocked = false;
    try { await briefService.startItem(USER, taskItem.insertId); } catch (err) { startBlocked = err.code === 'GATE_PENDING'; }
    try { await briefService.runAll(USER, taskPlan.insertId); } catch (err) { runAllBlocked = err.code === 'GATE_PENDING'; }
    delete process.env.STUDIO_V2_DESIGN_BRIEF;
    check('开关打开且未 G1 时 startItem 被拦截', startBlocked === true);
    check('开关打开且未 G1 时 runAll 被拦截', runAllBlocked === true);

    // 初始
    let state = await service.getBriefState(USER, projectId);
    check('初始无设计 Brief', state.brief === null && state.versions.length === 0);
    let gateBlocked = false;
    try { await service.assertG1(USER, projectId); } catch (err) { gateBlocked = err.code === 'GATE_PENDING'; }
    check('未确认时 G1 门禁拒绝', gateBlocked === true);

    // 抽取草稿
    state = await service.createDraft(USER, projectId);
    briefId = state.brief.id;
    const v1 = state.currentVersion;
    const f1 = v1.content.fields || {};
    check('创建 v1 草稿', v1.version === 1 && v1.status === 'draft');
    check('抽取总建筑面积 420', Number(f1.totalArea.value) === 420);
    check('抽取层数 3', Number(f1.floors.value) === 3);
    check('抽取卧室 6', Number(f1.bedrooms.value) === 6);
    check('抽取卫生间 5', Number(f1.bathrooms.value) === 5);
    check('抽取车位 2（双车位）', Number(f1.cars.value) === 2);
    check('抽取地块 18×25m', Number(f1.lotW.value) === 18 && Number(f1.lotH.value) === 25);
    check('抽取高差 2.4m', Number(f1.levelDrop.value) === 2.4);
    check('缺项列出用地面积（不编造默认值）', v1.missing.some((m) => m.key === 'siteArea') && f1.siteArea.value === null);
    check('来源字段保留', Array.isArray(v1.sources) && v1.sources.some((s) => s.field === 'totalArea'));

    // 更新与版本冲突
    let stale = false;
    try {
      await service.updateBrief(USER, briefId, { expectedVersion: 99, content: v1.content });
    } catch (err) { stale = err.code === 'VERSION_CONFLICT'; }
    check('expectedVersion 不符拒绝更新', stale === true);

    const fields = { ...v1.content.fields, totalArea: { ...v1.content.fields.totalArea, value: 430 } };
    state = await service.updateBrief(USER, briefId, { expectedVersion: 1, content: { fields }, missing: [] });
    check('草稿更新成功', Number(state.currentVersion.content.fields.totalArea.value) === 430 && state.currentVersion.status === 'draft');

    // G1 确认
    state = await service.confirmBrief(USER, briefId, { expectedVersion: 1, comment: '设计条件确认' });
    check('G1 确认后版本 confirmed', state.currentVersion.status === 'confirmed' && state.brief.status === 'locked');
    check('G1 确认后门禁通过', (await service.isG1Approved(USER, projectId)) === true);
    const [reviews] = await db.query("SELECT id, status, gate, target_version FROM kbit_reviews WHERE user_id = ? AND project_id = ? AND gate = 'g1'", [USER, projectId]);
    check('写入 G1 审核记录', reviews.length === 1 && reviews[0].status === 'approved' && Number(reviews[0].target_version) === 1);
    const [audits] = await db.query("SELECT action FROM kbit_audit_logs WHERE user_id = ? AND project_id = ? AND action = 'design_brief.confirmed_g1'", [USER, projectId]);
    check('写入 G1 审计日志', audits.length === 1);

    // 已确认不可原地改
    let locked = false;
    try { await service.updateBrief(USER, briefId, { expectedVersion: 1, content: { fields } }); }
    catch (err) { locked = err.code === 'VERSION_CONFLICT'; }
    check('已确认版本不可原地修改', locked === true);

    // 修订新版本
    state = await service.reviseBrief(USER, briefId);
    check('修订生成 v2 草稿', state.currentVersion.version === 2 && state.currentVersion.status === 'draft' && state.brief.status === 'draft');
    check('修订后需重新确认 G1', (await service.isG1Approved(USER, projectId)) === false);
    check('修订返回受影响任务列表数组', Array.isArray(state.affectedTasks));
    const versions = await service.listVersions(USER, briefId);
    check('版本历史保留 v1/v2', versions.length === 2 && versions.some((v) => v.version === 1 && v.status === 'confirmed'));

    state = await service.confirmBrief(USER, briefId, { expectedVersion: 2 });
    check('v2 可再次确认', state.currentVersion.status === 'confirmed' && state.brief.currentVersion === 2);
    const [reviews2] = await db.query("SELECT COUNT(*) AS n FROM kbit_reviews WHERE user_id = ? AND project_id = ? AND gate = 'g1' AND status = 'approved'", [USER, projectId]);
    check('G1 审核记录累计 2 条', Number(reviews2[0].n) === 2);

    // 权限隔离
    const other = await service.getBriefState('stageb-other-user', projectId);
    check('其他用户无法看到该 Brief', other.brief === null);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-02：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
