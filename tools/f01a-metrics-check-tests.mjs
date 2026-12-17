#!/usr/bin/env node
/**
 * F-01A-M1 测试：几何/指标一致性校核（Brief + 面积表 + 总图 + 场地研究）
 * 用法：node tools/f01a-metrics-check-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_RBAC = 'false';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const metrics = require('../backend/services/metricsCheckService');
let userId = ''; let projectId = null;

async function cleanup() {
  if (projectId) {
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_design_brief_versions WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_design_briefs WHERE project_id = ?', [projectId]);
    await db.query('DELETE FROM kbit_studio_projects WHERE id = ?', [projectId]);
  }
  if (userId) await db.query('DELETE FROM kbit_users WHERE id = ?', [userId]);
}

const PROGRAM_OK = `## 面积分配表（建议值）

总建筑面积：100 平方米（2 层）

### 一层
| 功能区 | 面积（㎡） |
| --- | --- |
| 客厅 | 40.0 |
| 餐厅 | 10.0 |
| **一层小计** | **50.0** |

### 二层
| 功能区 | 面积（㎡） |
| --- | --- |
| 主卧 1（卧室） | 20.0 |
| 次卧 2 | 10.0 |
| 主卫 1 | 5.0 |
| 车库 | 5.0 |
| 家庭厅 | 10.0 |
| **二层小计** | **50.0** |

### 核对
- 卧室 2 间；卫生间 1 个；车位 1 个。`;

const PROGRAM_BAD = PROGRAM_OK.replace('| 客厅 | 40.0 |', '| 客厅 | 60.0 |').replace('卧室 2 间；卫生间 1 个', '卧室 3 间；卫生间 2 个');

const SITE_TEXT = `## 总图落位（建议值）

用地：20.0m × 25.0m ≈ 500.0㎡；建筑基底 50.0㎡（2 层合计 100㎡）。
- 退界：北退 3m、东退 5m、西退 6m、南退 6m（建议值）
- 场地高差约 2.0m。`;

(async () => {
  try {
    await cleanup();
    const [u] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01a-metrics@test.local', 'f01a-metrics', 'x']);
    userId = String(u.insertId);
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'F01A 指标校核项目')", [userId]);
    projectId = p.insertId;
    const fields = {
      totalArea: { label: '总建筑面积', value: 100, unit: '㎡' }, floors: { label: '层数', value: 2 },
      bedrooms: { label: '卧室', value: 2 }, bathrooms: { label: '卫生间', value: 1 }, cars: { label: '车位', value: 1 },
      siteArea: { label: '用地面积', value: 500, unit: '㎡' }, lotW: { label: '地块宽', value: 20 }, lotH: { label: '地块深', value: 25 },
      levelDrop: { label: '高差', value: 2, unit: 'm' }
    };
    const [bd] = await db.query("INSERT INTO kbit_design_briefs (user_id, project_id, status, current_version) VALUES (?, ?, 'confirmed', 1)", [userId, projectId]);
    const [bv] = await db.query("INSERT INTO kbit_design_brief_versions (brief_id, project_id, user_id, version, content_json, missing_json, status, confirmed_at) VALUES (?, ?, ?, 1, ?, '[]', 'confirmed', NOW())", [bd.insertId, projectId, userId, JSON.stringify({ fields })]);
    const [plan] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title) VALUES (?, ?, 'F01A 指标任务单')", [userId, projectId]);
    const [prog] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 1, 'program', '面积分配', '生成面积表', 'review', 'none', ?)", [plan.insertId, userId, JSON.stringify({ text: PROGRAM_OK })]);
    await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 2, 'site', '总图落位', '生成总图', 'review', 'none', ?)", [plan.insertId, userId, JSON.stringify({ text: SITE_TEXT })]);

    const result = await metrics.checkProject(userId, projectId);
    const byId = Object.fromEntries(result.checks.map((c) => [c.id, c]));
    check('指标校核返回 checks 与 summary', result.checks.length > 10 && result.summary.total === result.checks.length);
    check('核心指标解析正确', result.metrics.totalArea === 100 && result.metrics.siteArea === 500 && result.metrics.roomAreaSum === 100 && result.metrics.footprint === 50);
    check('面积表合计与总面积一致', byId.room_area_sum?.status === 'pass');
    check('分层面积一致', byId.floor_area_split?.status === 'pass');
    check('卧室/卫生间/车位数量一致', byId.count_bedrooms?.status === 'pass' && byId.count_bathrooms?.status === 'pass' && byId.count_cars?.status === 'pass');
    check('用地/尺寸/密度/基底校验通过', byId.site_area?.status === 'pass' && byId.lot_dimensions?.status === 'pass' && byId.density_far?.status === 'pass' && byId.footprint_match?.status === 'pass');
    check('高差一致', byId.height_difference?.status === 'pass');
    check('建议退界给出警告', byId.setbacks?.status === 'warn');

    // 制造不一致：房间合计 120、卧室 3、卫生间 2，并增加 Brief 缺项
    await db.query('UPDATE kbit_brief_items SET output_json = ? WHERE id = ?', [JSON.stringify({ text: PROGRAM_BAD }), prog.insertId]);
    await db.query("UPDATE kbit_design_brief_versions SET missing_json = ? WHERE id = ?", [JSON.stringify([{ key: 'setback', label: '退界规范值' }]), bv.insertId]);
    const bad = await metrics.checkProject(userId, projectId);
    const badById = Object.fromEntries(bad.checks.map((c) => [c.id, c]));
    check('房间合计不一致 → fail', badById.room_area_sum?.status === 'fail');
    check('数量不一致 → warn', badById.count_bedrooms?.status === 'warn' && badById.count_bathrooms?.status === 'warn');
    check('Brief 缺项 → warn', badById.brief_missing?.status === 'warn');
    const text = metrics.formatMetricsText(bad);
    check('校核文本包含标题与状态符号', text.includes('合计') && text.includes('卧室数量') && text.includes('✗'));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nF-01A-M1（指标校核）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
