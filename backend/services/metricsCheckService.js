/**
 * F-01A-M1 几何 / 指标一致性校核
 * 读取 Design Brief（设计条件字段）、面积表任务（program）、总图任务（site）、场地研究（research）
 * 输出可解释的 metrics + checks（pass / warn / missing / fail），不自动改写设计数据。
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');
const designBrief = require('./designBriefService');

function num(value) {
  if (value == null || value === '') return null;
  const m = String(value).match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}
function fmt(n, unit = '') { return n == null ? '待补' : `${Number(Number(n).toFixed(2))}${unit}`; }
function itemText(row) {
  if (!row) return '';
  try { const out = typeof row.output_json === 'string' ? JSON.parse(row.output_json) : row.output_json; return String(out?.text || ''); } catch { return ''; }
}

/** 解析 ### 一层 / ### 二层 表格中的房间面积（跳过小计、合计、总建筑面积、表头） */
function parseAreaTable(text) {
  const lines = String(text || '').split(/\r?\n/);
  const sections = {};
  let current = '未分层';
  let totalAreaHeader = null;
  for (const raw of lines) {
    const line = raw.trim();
    const h = line.match(/^###\s*(.+)/);
    if (h) { current = h[1].trim(); if (!sections[current]) sections[current] = 0; continue; }
    const m = line.match(/总建筑面积[：:]\s*([\d.]+)/);
    if (m && !totalAreaHeader) totalAreaHeader = Number(m[1]);
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.replace(/\*/g, '').trim());
    if (cells.length < 3) continue;
    const label = cells[1]; const area = num(cells[2]);
    if (area == null || !label) continue;
    if (/面积（|功能区|^---|小计|合计|总建筑面积/.test(label)) continue;
    if (!sections[current]) sections[current] = 0;
    sections[current] += area;
  }
  const floorSections = Object.entries(sections).filter(([k, v]) => /层/.test(k) && v > 0);
  const excludedSection = /合计|核对|总计|汇总/;
  let roomEntries = Object.entries(sections).filter(([k, v]) => v > 0 && !excludedSection.test(k));
  if (floorSections.length > 0) roomEntries = roomEntries.filter(([k]) => /层/.test(k) || k === '未分层');
  const roomAreaSum = roomEntries.reduce((a, [, v]) => a + v, 0);
  const counts = {};
  const all = lines.join('\n');
  const cnt = (re) => { const m = all.match(re); return m ? Number(m[1]) : null; };
  counts.bedrooms = cnt(/卧室\s*(\d+)\s*间/i);
  counts.bathrooms = cnt(/卫生间\s*(\d+)\s*个/i);
  counts.cars = cnt(/车位\s*(\d+)\s*个/i);
  return { roomAreaSum: roomAreaSum > 0 ? roomAreaSum : null, sections, floorSections: floorSections.map(([name, area]) => ({ name, area })), totalAreaHeader, counts };
}

function extractSite(text) {
  const s = String(text || '');
  const site = {};
  const m1 = s.match(/用地[：:]\s*([\d.]+)\s*m\s*[×x*]\s*([\d.]+)\s*m[^0-9]*([\d.]+)\s*㎡/);
  if (m1) { site.lotW = Number(m1[1]); site.lotH = Number(m1[2]); site.siteArea = Number(m1[3]); }
  if (site.siteArea == null) { const m = s.match(/地块面积\s*([\d.]+)\s*㎡/); if (m) site.siteArea = Number(m[1]); }
  const mBase = s.match(/建筑基底\s*([\d.]+)\s*㎡/);
  if (mBase) site.footprint = Number(mBase[1]);
  const mDrop = s.match(/高差[约：:]*\s*([\d.]+)\s*m/);
  if (mDrop) site.levelDrop = Number(mDrop[1]);
  site.setbackMissing = /退界[：:][^。\n]*未提供|无退界标注|资料未提供/.test(s);
  site.setbackAdvisory = /退界[：:][^\n]*建议值/.test(s) || /退界[：:][^\n]*退/.test(s);
  return site;
}

function makeCheck(id, label, status, actual, expected, message, unit = '') {
  return { id, label, status, actual, expected, message, unit };
}
function buildSummary(checks) {
  const summary = { pass: 0, warn: 0, missing: 0, fail: 0, total: checks.length };
  for (const c of checks) { if (summary[c.status] != null) summary[c.status] += 1; }
  return summary;
}

async function loadLatestOutput(userId, projectId, kind) {
  const [rows] = await db.query(
    `SELECT i.id, i.kind, i.title, i.output_json, i.status
       FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE b.project_id = ? AND b.user_id = ? AND i.kind = ? AND i.status IN ('review','done') AND i.output_json IS NOT NULL
      ORDER BY i.id DESC LIMIT 1`,
    [projectId, userId, kind]
  );
  return rows[0] || null;
}

async function checkProject(userId, projectId) {
  if (flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
  } else {
    const [rows] = await db.query('SELECT id FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
    if (!rows[0]) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
  }
  let briefState = { brief: null, currentVersion: null };
  try { briefState = await designBrief.getBriefState(userId, Number(projectId)); } catch { /* no brief */ }
  const fields = briefState.currentVersion?.content?.fields || {};
  const f = (key) => fields[key]?.value != null ? fields[key].value : null;
  const missing = Array.isArray(briefState.currentVersion?.missing) ? briefState.currentVersion.missing : [];

  const [programRow, siteRow, researchRow] = await Promise.all([
    loadLatestOutput(userId, Number(projectId), 'program'),
    loadLatestOutput(userId, Number(projectId), 'site'),
    loadLatestOutput(userId, Number(projectId), 'research')
  ]);
  const programText = itemText(programRow);
  const siteText = itemText(siteRow);
  const researchText = itemText(researchRow);
  const area = parseAreaTable(programText);
  const site = extractSite(siteText || researchText);
  const briefSiteText = researchText && /退界/.test(researchText) ? researchText : '';
  if (!site.setbackMissing && briefSiteText && /退界[：:]/.test(briefSiteText) && /未提供|无退界标注/.test(briefSiteText)) site.setbackMissing = true;

  const newChecks = [];
  const add = (...args) => newChecks.push(makeCheck(...args));

  const briefStatus = briefState.currentVersion ? (['confirmed', 'locked'].includes(briefState.currentVersion.status) ? 'pass' : 'warn') : 'missing';
  add('design_brief', '设计 Brief（G1）', briefStatus, briefState.currentVersion ? briefState.currentVersion.status : null, 'confirmed', briefState.currentVersion ? (briefStatus === 'pass' ? '设计 Brief 已确认' : '设计 Brief 尚未确认') : '尚未生成设计 Brief');

  const totalArea = num(f('totalArea'));
  const floors = num(f('floors'));
  const siteArea = num(f('siteArea')) ?? site.siteArea ?? null;
  const lotW = num(f('lotW')) ?? site.lotW ?? null;
  const lotH = num(f('lotH')) ?? site.lotH ?? null;
  const levelDrop = num(f('levelDrop')) ?? site.levelDrop ?? null;
  const bedrooms = num(f('bedrooms'));
  const bathrooms = num(f('bathrooms'));
  const cars = num(f('cars'));

  add('total_area', '总建筑面积', totalArea != null && totalArea > 0 ? 'pass' : 'missing', totalArea, '>0', totalArea != null ? `总建筑面积 ${fmt(totalArea, '㎡')}` : '设计 Brief 未提供总建筑面积', '㎡');

  if (totalArea != null && area.roomAreaSum != null) {
    const diff = Number((area.roomAreaSum - totalArea).toFixed(2));
    const ok = Math.abs(diff) <= Math.max(1, totalArea * 0.01);
    add('room_area_sum', '面积表房间合计与总建筑面积一致', ok ? 'pass' : 'fail', area.roomAreaSum, totalArea, ok ? `面积表合计 ${fmt(area.roomAreaSum, '㎡')}，与总面积一致（偏差 ${diff}㎡）` : `面积表合计 ${fmt(area.roomAreaSum, '㎡')} ≠ 总面积 ${fmt(totalArea, '㎡')}（偏差 ${diff}㎡）`, '㎡');
  } else {
    add('room_area_sum', '面积表房间合计与总建筑面积一致', 'missing', area.roomAreaSum, totalArea, '未找到可解析的面积表任务（program）或总建筑面积');
  }

  if (floors != null && totalArea != null && area.floorSections.length > 0) {
    const expected = totalArea / floors;
    const bad = area.floorSections.filter((s) => Math.abs(s.area - expected) > Math.max(1, expected * 0.02));
    add('floor_area_split', '各层面积与层数/总建筑面积一致', bad.length === 0 ? 'pass' : 'warn', area.floorSections.map((s) => `${s.name}=${fmt(s.area, '㎡')}`).join('；'), `每层约 ${fmt(expected, '㎡')}`, bad.length === 0 ? `共 ${area.floorSections.length} 层，各层面积与 ${fmt(expected, '㎡')} 一致` : `部分楼层面积偏离每层均值：${bad.map((s) => `${s.name}=${fmt(s.area, '㎡')}`).join('；')}`, '㎡');
  } else {
    add('floor_area_split', '各层面积与层数/总建筑面积一致', 'missing', null, floors ? `每层约 ${fmt(totalArea / floors, '㎡')}` : null, '缺少层数或分层面积表');
  }

  const countCheck = (key, label, expected, detected, unit) => {
    if (expected == null || detected == null) add(`count_${key}`, label, 'missing', detected, expected, `${label}在 Brief 或面积表核对段中缺失`, unit);
    else add(`count_${key}`, label, expected === detected ? 'pass' : 'warn', detected, expected, expected === detected ? `${label} ${detected}${unit} 与 Brief 一致` : `${label}面积表 ${detected}${unit} ≠ Brief ${expected}${unit}`, unit);
  };
  countCheck('bedrooms', '卧室数量', bedrooms, area.counts.bedrooms, '间');
  countCheck('bathrooms', '卫生间数量', bathrooms, area.counts.bathrooms, '个');
  countCheck('cars', '车位数量', cars, area.counts.cars, '个');

  add('site_area', '用地面积', siteArea != null && siteArea > 0 ? 'pass' : 'missing', siteArea, '>0', siteArea != null ? `用地面积 ${fmt(siteArea, '㎡')}` : '未找到用地面积（Brief/总图/场地研究）', '㎡');

  if (lotW != null && lotH != null && siteArea != null) {
    const rect = lotW * lotH; const diff = Math.abs(rect - siteArea);
    add('lot_dimensions', '地块长×宽与用地面积一致', diff <= Math.max(2, siteArea * 0.02) ? 'pass' : 'warn', rect, siteArea, diff <= Math.max(2, siteArea * 0.02) ? `长×宽 = ${fmt(lotW)}m × ${fmt(lotH)}m = ${fmt(rect, '㎡')}，与用地 ${fmt(siteArea, '㎡')} 一致` : `长×宽 = ${fmt(rect, '㎡')} ≠ 用地 ${fmt(siteArea, '㎡')}`, '㎡');
  } else {
    add('lot_dimensions', '地块长×宽与用地面积一致', 'missing', null, siteArea, '缺少地块长/宽或用地面积');
  }

  if (totalArea != null && siteArea != null && floors != null && floors > 0) {
    const footprint = totalArea / floors; const coverage = footprint / siteArea; const far = totalArea / siteArea;
    const ok = coverage <= 0.6 && far <= 1.0;
    add('density_far', '建筑密度/容积率（概念级）', ok ? 'pass' : 'warn', `基底 ${fmt(footprint, '㎡')}；密度 ${(coverage * 100).toFixed(1)}%；容积率 ${far.toFixed(2)}`, '密度≤60% 且 容积率≤1.0（参考）', ok ? '按概念级阈值校核通过；具体以当地规划为准' : '超出概念级参考阈值，请核对规划条件/层数/面积', '');
    if (site.footprint != null) {
      add('footprint_match', '总图建筑基底与面积表计算一致', Math.abs(site.footprint - footprint) <= Math.max(1, footprint * 0.02) ? 'pass' : 'warn', site.footprint, Number(footprint.toFixed(2)), Math.abs(site.footprint - footprint) <= Math.max(1, footprint * 0.02) ? `总图基底 ${fmt(site.footprint, '㎡')} = 总建筑面积/层数` : `总图基底 ${fmt(site.footprint, '㎡')} ≠ 计算基底 ${fmt(footprint, '㎡')}`, '㎡');
    }
  } else {
    add('density_far', '建筑密度/容积率（概念级）', 'missing', null, null, '缺少总建筑面积/层数/用地面积');
  }

  add('setbacks', '退界/用地边界', site.setbackMissing ? 'warn' : (site.setbackAdvisory ? 'warn' : 'missing'), site.setbackMissing ? '缺失/未标注' : (site.setbackAdvisory ? '建议值' : null), '规范值/经确认退界', site.setbackMissing ? '退界资料未提供或无退界标注，需补充规范要求' : (site.setbackAdvisory ? '退界为任务建议值，需甲方/规范确认' : '未找到退界信息'));

  const heightSource = researchText || siteText;
  const heightOk = levelDrop != null && /高差/.test(heightSource);
  add('height_difference', '场地高差', heightOk ? 'pass' : (levelDrop != null ? 'warn' : 'missing'), levelDrop, 'Brief/场地资料一致', heightOk ? `高差约 ${fmt(levelDrop, 'm')}，与场地资料一致` : (levelDrop != null ? 'Brief 有高差，但场地资料未检索到高差描述' : '缺少场地高差'), 'm');

  if (missing.length > 0) add('brief_missing', '设计条件缺项', 'warn', missing.map((m) => m.label || m.key || m).join('、'), '无缺项', `设计 Brief 仍有 ${missing.length} 项待补：${missing.map((m) => m.label || m.key || m).join('、')}`);
  else add('brief_missing', '设计条件缺项', 'pass', 0, 0, '设计 Brief 未列出缺项');

  return {
    projectId: Number(projectId),
    checkedAt: new Date().toISOString(),
    source: {
      briefVersionId: briefState.currentVersion?.id || null,
      briefVersion: briefState.currentVersion?.version || null,
      programItemId: programRow ? Number(programRow.id) : null,
      siteItemId: siteRow ? Number(siteRow.id) : null,
      researchItemId: researchRow ? Number(researchRow.id) : null
    },
    metrics: {
      totalArea, floors, siteArea, lotW, lotH, levelDrop,
      roomAreaSum: area.roomAreaSum, floorAreas: area.floorSections, counts: area.counts,
      footprint: totalArea != null && floors ? Number((totalArea / floors).toFixed(2)) : null,
      coverage: totalArea != null && floors && siteArea ? Number(((totalArea / floors) / siteArea).toFixed(4)) : null,
      far: totalArea != null && siteArea ? Number((totalArea / siteArea).toFixed(4)) : null
    },
    checks: newChecks,
    summary: buildSummary(newChecks)
  };
}

function formatMetricsText(result) {
  if (!result) return '尚未进行指标校核。';
  const lines = [`合计 ${result.summary.total} 项：通过 ${result.summary.pass} · 警告 ${result.summary.warn} · 缺失 ${result.summary.missing} · 不一致 ${result.summary.fail}`];
  for (const c of result.checks) {
    const mark = c.status === 'pass' ? '✓' : c.status === 'fail' ? '✗' : '!';
    lines.push(`- [${mark}] ${c.label}：${c.message}`);
  }
  return lines.join('\n');
}

module.exports = { checkProject, formatMetricsText, parseAreaTable, extractSite };
