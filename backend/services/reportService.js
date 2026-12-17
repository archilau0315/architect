/**
 * E-03 整套汇报装配与离线包
 * - 装配：项目 + 设计 Brief + 方向 + 任务产物 + 交付版本 + 素材 + 来源/许可
 * - 版本：每次装配/局部修改生成新版本（kbit_report_versions）
 * - 比较：按章节比较两个版本
 * - 离线包：报告 HTML + manifest（来源/许可/交付清单）+ 最新交付文件
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { buildHtmlFile } = require('./studioExport');
const { STUDIO_DIR, saveBuffer } = require('./studioAssets');
const { createZip } = require('./zipService');
const metricsCheck = require('./metricsCheckService');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}
function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function mapReport(row, withContent = false) {
  const report = { id: Number(row.id), projectId: Number(row.project_id), version: Number(row.version), title: row.title, fileUrl: row.file_url || null, createdAt: row.created_at };
  if (withContent) report.content = parseJson(row.content_json, {});
  return report;
}

async function buildContent(userId, projectId) {
  const [prows] = await db.query('SELECT id, name FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
  if (!prows[0]) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  const project = prows[0];

  const [briefRows] = await db.query(
    `SELECT v.content_json, v.version FROM kbit_design_briefs b JOIN kbit_design_brief_versions v ON v.brief_id = b.id AND v.version = b.current_version
      WHERE b.project_id = ? AND b.user_id = ? LIMIT 1`,
    [projectId, userId]
  );
  const briefFields = parseJson(briefRows[0]?.content_json, {})?.fields || {};
  const briefLines = Object.entries(briefFields).filter(([, f]) => f && f.value != null).map(([key, f]) => `${f.label || key}：${f.value}${f.unit || ''}`);
  const briefText = briefRows[0] ? `Brief v${briefRows[0].version}\n${briefLines.join('\n')}` : '尚未生成设计 Brief';

  const [directions] = await db.query('SELECT id, title, summary, status FROM kbit_directions WHERE user_id = ? AND project_id = ? ORDER BY id ASC', [userId, projectId]);
  const directionText = directions.length === 0 ? '尚未生成方向'
    : directions.map((d) => `${d.status === 'approved' ? '【已选定】' : ''}${d.title}：${d.summary || ''}（${d.status}）`).join('\n');

  const [tasks] = await db.query(
    `SELECT i.id, i.title, i.kind, i.status, i.output_json, b.title AS plan_title
       FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE b.project_id = ? AND b.user_id = ? ORDER BY i.id DESC LIMIT 100`,
    [projectId, userId]
  );
  const uniqueTasks = [];
  const seenTaskKeys = new Set();
  for (const t of tasks) {
    const key = `${t.kind}:${t.title}`;
    if (seenTaskKeys.has(key)) continue;
    seenTaskKeys.add(key);
    uniqueTasks.push(t);
  }
  const statusCounts = uniqueTasks.reduce((acc, t) => { const k = t.status || 'unknown'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  const taskText = uniqueTasks.length === 0 ? '尚无任务项' : [
    `共 ${uniqueTasks.length} 项（原始 ${tasks.length}，按类型+标题去重保留最新）｜${Object.entries(statusCounts).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    ...uniqueTasks.map((t) => {
      const out = parseJson(t.output_json, {})?.text || '';
      return `- [${t.kind}] ${t.title}（${t.status}）${out ? `：${String(out).replace(/\s+/g, ' ').slice(0, 200)}` : ''}`;
    })
  ].join('\n');

  const [deliverables] = await db.query(
    'SELECT id, title, formats_json, version, status, file_url FROM kbit_deliverable_versions WHERE project_id = ? AND user_id = ? AND status <> \'superseded\' ORDER BY id DESC LIMIT 100',
    [projectId, userId]
  );
  const deliverableText = deliverables.length === 0 ? '尚无交付版本' : deliverables.map((d) => `- ${d.title} v${d.version}（${d.status}）· ${parseJson(d.formats_json, []).join('/')}`).join('\n');

  const [media] = await db.query('SELECT id, url, operation, prompt, provider FROM kbit_project_media WHERE project_id = ? AND user_id = ? ORDER BY id DESC LIMIT 100', [projectId, userId]);
  const [tagRows] = await db.query("SELECT tag_group, tag, license, asset_type, asset_id FROM kbit_asset_tags WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 200", [userId, projectId]);
  const [sources] = await db.query('SELECT id, name, kind, status FROM kbit_knowledge_sources WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 100', [userId, projectId]);
  const imageRe = /\.(jpg|jpeg|png|webp|gif|svg)(\?|$)/i;
  const images = media.filter((m) => imageRe.test(String(m.url || ''))).map((m) => ({ id: Number(m.id), url: m.url, caption: `${m.operation || '素材'} · ${String(m.prompt || '').slice(0, 80)}`, provider: m.provider || null }));
  const drawings = [];
  try {
    for (const file of fs.readdirSync(STUDIO_DIR)) {
      if (!file.startsWith(`drawing-${projectId}-`) || !/\.(svg|png|jpg|jpeg|webp)$/i.test(file)) continue;
      drawings.push({ name: file.replace(`drawing-${projectId}-`, '').replace(/\.(svg|png|jpg|jpeg|webp)$/i, ''), url: `/api/upload/studio/${file}` });
    }
  } catch { /* 没有图纸文件 */ }
  let metrics = null;
  try { metrics = await metricsCheck.checkProject(userId, projectId); } catch { metrics = null; }

  return {
    generatedAt: new Date().toISOString(),
    project: { id: Number(project.id), name: project.name },
    sections: [
      { key: 'brief', title: '设计 Brief', content: briefText },
      { key: 'directions', title: '设计方向', content: directionText },
      { key: 'tasks', title: '任务与产物', content: taskText },
      { key: 'deliverables', title: '交付版本', content: deliverableText },
      { key: 'assets', title: '素材与许可', content: media.length === 0 ? '尚无项目素材' : media.map((m) => `- 素材 #${m.id}（${m.provider || '未知来源'}）${m.operation || ''}：${String(m.prompt || '').slice(0, 120)}`).join('\n') },
      { key: 'checks', title: '指标校核', content: metricsCheck.formatMetricsText(metrics) },
      { key: 'sources', title: '来源清单', content: sources.length === 0 ? '尚无知识来源' : sources.map((s) => `- ${s.name}（${s.kind}/${s.status}）`).join('\n') }
    ],
    assets: media.map((m) => ({ id: Number(m.id), type: 'project_media', url: m.url, operation: m.operation, prompt: m.prompt || '', provider: m.provider || null })),
    images,
    drawings,
    licenses: tagRows.filter((t) => t.license).map((t) => ({ assetType: t.asset_type, assetId: Number(t.asset_id), group: t.tag_group, tag: t.tag, license: t.license })),
    sources: sources.map((s) => ({ id: Number(s.id), name: s.name, kind: s.kind, status: s.status })),
    metrics,
    deliverables: deliverables.map((d) => ({ id: Number(d.id), title: d.title, version: Number(d.version), status: d.status, formats: parseJson(d.formats_json, []), fileUrl: d.file_url || null }))
  };
}

function renderReportHtml(title, content) {
  const gallery = (items, empty) => (items && items.length > 0
    ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:14px 0">${items.map((it) => `<figure style="margin:0;background:#0b1220;border:1px solid #1f2937;border-radius:10px;padding:8px"><img src="${escapeHtml(it.url)}" alt="${escapeHtml(it.name || it.caption || '')}" loading="lazy" style="width:100%;height:auto;border-radius:6px;display:block" /><figcaption style="margin-top:6px;font-size:12px;color:#94a3b8">${escapeHtml(it.caption || it.name || '')}</figcaption></figure>`).join('')}</div>`
    : `<p style="color:#94a3b8;font-size:13px">${escapeHtml(empty)}</p>`);
  const deliverableCards = (items) => {
    if (!items || items.length === 0) return '<p style="color:#94a3b8;font-size:13px">尚无当前交付版本</p>';
    return `<div style="display:grid;gap:8px;margin:14px 0">${items.map((d) => `<div style="border:1px solid #1f2937;border-radius:8px;padding:10px 12px;background:#0b1220"><strong style="color:#f8fafc">${escapeHtml(d.title || '')}</strong> <span style="color:#94a3b8;font-size:12px">v${Number(d.version) || 1} · ${escapeHtml((d.formats || []).join('/'))} · ${escapeHtml(d.status || '')}</span>${d.fileUrl ? ` <a href="${escapeHtml(d.fileUrl)}" target="_blank" rel="noreferrer" style="color:#60a5fa">打开/下载</a>` : ''}</div>`).join('')}</div>`;
  };
  return content.sections.map((section) => {
    let extra = '';
    if (section.key === 'assets') extra = `<h3 style="color:#e2e8f0">项目图片</h3>${gallery(content.images || [], '尚无项目图片')}<h3 style="color:#e2e8f0">图纸（概念级/示意）</h3>${gallery((content.drawings || []).map((d) => ({ ...d, caption: d.name })), '尚无图纸文件')}`;
    if (section.key === 'deliverables') extra = deliverableCards(content.deliverables || []);
    return `<section id="${escapeHtml(section.key)}"><h2>${escapeHtml(section.title)}</h2>${extra}<pre style="white-space:pre-wrap">${escapeHtml(section.content)}</pre></section>`;
  }).join('\n');
}

async function saveNewVersion(userId, projectId, title, content) {
  const [rows] = await db.query('SELECT MAX(version) AS v FROM kbit_report_versions WHERE project_id = ? AND user_id = ?', [projectId, userId]);
  const next = Number(rows[0]?.v || 0) + 1;
  const { url } = buildHtmlFile({ title, html: `<h1>${escapeHtml(title)}</h1>${renderReportHtml(title, content)}`, filename: `report-${projectId}-v${next}-${Date.now()}.html` });
  const [r] = await db.query('INSERT INTO kbit_report_versions (user_id, project_id, version, title, content_json, file_url) VALUES (?, ?, ?, ?, ?, ?)', [userId, projectId, next, title, JSON.stringify(content), url]);
  const [fresh] = await db.query('SELECT * FROM kbit_report_versions WHERE id = ? LIMIT 1', [r.insertId]);
  return mapReport(fresh[0], true);
}

async function assembleReport(userId, projectId, { title = '项目汇报' } = {}) {
  const content = await buildContent(userId, projectId);
  return saveNewVersion(userId, projectId, String(title || content.project.name).slice(0, 200), content);
}

async function listReports(userId, projectId) {
  const [rows] = await db.query('SELECT * FROM kbit_report_versions WHERE user_id = ? AND project_id = ? ORDER BY version DESC LIMIT 100', [userId, projectId]);
  return rows.map((row) => mapReport(row));
}

async function getReport(userId, reportId) {
  const [rows] = await db.query('SELECT * FROM kbit_report_versions WHERE id = ? AND user_id = ? LIMIT 1', [reportId, userId]);
  if (!rows[0]) throw bad('REPORT_NOT_FOUND', '汇报版本不存在或无权访问');
  return mapReport(rows[0], true);
}

async function updateSection(userId, reportId, { section = '', content = '', title = '' } = {}) {
  const report = await getReport(userId, reportId);
  const key = String(section || '').trim();
  const target = report.content.sections.find((s) => s.key === key);
  if (!target) throw bad('VALIDATION_FAILED', '章节不存在');
  target.content = String(content || '');
  if (title) report.title = String(title).slice(0, 200);
  return saveNewVersion(userId, report.projectId, report.title, report.content);
}

async function compareReports(userId, projectId, aVersion, bVersion) {
  const [rows] = await db.query('SELECT * FROM kbit_report_versions WHERE user_id = ? AND project_id = ? AND version IN (?, ?)', [userId, projectId, Number(aVersion), Number(bVersion)]);
  const a = rows.find((r) => Number(r.version) === Number(aVersion));
  const b = rows.find((r) => Number(r.version) === Number(bVersion));
  if (!a || !b) throw bad('REPORT_NOT_FOUND', '对比的汇报版本不存在');
  const ac = parseJson(a.content_json, {}).sections || [];
  const bc = parseJson(b.content_json, {}).sections || [];
  const keys = [...new Set([...ac.map((s) => s.key), ...bc.map((s) => s.key)])];
  const changes = [];
  keys.forEach((key) => {
    const sa = ac.find((s) => s.key === key);
    const sb = bc.find((s) => s.key === key);
    if (!sa) changes.push({ key, status: 'added', after: sb.content, title: sb.title });
    else if (!sb) changes.push({ key, status: 'removed', before: sa.content, title: sa.title });
    else if (sa.content !== sb.content || sa.title !== sb.title) changes.push({ key, status: 'changed', title: sb.title, before: sa.content, after: sb.content });
  });
  return { projectId: Number(projectId), a: Number(aVersion), b: Number(bVersion), changed: changes.length > 0, changes };
}

async function exportReportZip(userId, reportId) {
  const report = await getReport(userId, reportId);
  const entries = [];
  const manifest = {
    projectId: report.projectId, reportId: report.id, reportVersion: report.version, title: report.title,
    exportedAt: new Date().toISOString(), sections: report.content.sections.map((s) => ({ key: s.key, title: s.title })),
    sources: report.content.sources || [], licenses: report.content.licenses || [], deliverables: report.content.deliverables || [],
    images: report.content.images || [], drawings: report.content.drawings || []
  };
  const htmlName = path.basename(String(report.fileUrl || '').split('?')[0]);
  const htmlPath = path.join(STUDIO_DIR, htmlName);
  const urlMap = new Map();
  for (const img of report.content.images || []) {
    const name = path.basename(String(img.url || '').split('?')[0]);
    if (name) { urlMap.set(img.url, `images/${name}`); urlMap.set(`/api/upload/studio/${name}`, `images/${name}`); }
  }
  for (const d of report.content.drawings || []) {
    const name = path.basename(String(d.url || '').split('?')[0]);
    if (name) { urlMap.set(d.url, `drawings/${name}`); urlMap.set(`/api/upload/studio/${name}`, `drawings/${name}`); }
  }
  if (fs.existsSync(htmlPath)) {
    let html = fs.readFileSync(htmlPath, 'utf8');
    for (const [from, to] of urlMap) html = html.split(from).join(to);
    entries.push({ name: `report/${report.version}/report.html`, data: html });
  }
  for (const img of report.content.images || []) {
    const name = path.basename(String(img.url || '').split('?')[0]);
    const filePath = path.join(STUDIO_DIR, name);
    if (name && fs.existsSync(filePath)) entries.push({ name: `images/${name}`, data: fs.readFileSync(filePath) });
  }
  for (const d of report.content.drawings || []) {
    const name = path.basename(String(d.url || '').split('?')[0]);
    const filePath = path.join(STUDIO_DIR, name);
    if (name && fs.existsSync(filePath)) entries.push({ name: `drawings/${name}`, data: fs.readFileSync(filePath) });
  }
  for (const d of report.content.deliverables || []) {
    const name = path.basename(String(d.fileUrl || '').split('?')[0]);
    const filePath = path.join(STUDIO_DIR, name);
    if (name && fs.existsSync(filePath)) entries.push({ name: `deliverables/${name}`, data: fs.readFileSync(filePath) });
  }
  entries.unshift({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  const zip = createZip(entries);
  const url = saveBuffer(zip, `report-${report.projectId}-v${report.version}-offline-${Date.now()}.zip`);
  return { url, files: entries.length, manifest };
}

module.exports = { assembleReport, listReports, getReport, updateSection, compareReports, exportReportZip };
