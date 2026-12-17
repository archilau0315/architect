#!/usr/bin/env node
/**
 * F-01 最小真实试点（Lindfield 独立住宅，projectId=18）
 * 走 HTTP：Design Brief/G1 → 方向/G2 → 新任务单/模板拆解 → 真实模型运行 1 个任务
 *        → 审核通过 → 汇报装配/离线包 → 项目复盘候选（草稿）
 * 用法：node tools/f01-lindfield-pilot.mjs
 * 说明：会向项目 18 写入试点任务单/任务项/运行记录/汇报版本/复盘候选；不删除已有数据。
 */
import fs from 'node:fs';

const BASE = process.env.F01_BASE || 'http://127.0.0.1:3001/api';
const TOKEN = process.env.F01_TOKEN || 'dev-local';
const PROJECT_ID = Number(process.env.F01_PROJECT_ID || 18);
const RUN_TIMEOUT_MS = Number(process.env.F01_RUN_TIMEOUT_MS || 240000);

async function api(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'X-Session-Token': TOKEN, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) throw Object.assign(new Error(`${method} ${path} -> ${response.status} ${data?.error?.code || ''} ${data?.error?.message || ''}`), { status: response.status, data });
  return data;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const started = Date.now();
  const result = { projectId: PROJECT_ID, base: BASE, startedAt: new Date().toISOString(), steps: {} };

  // 1. Design Brief / G1
  let briefState = await api('GET', `/projects/${PROJECT_ID}/design-brief`);
  result.steps.designBrief0 = { briefId: briefState.brief?.id || null, status: briefState.currentVersion?.status || null };
  if (!briefState.brief || briefState.currentVersion?.status === 'draft' || !briefState.currentVersion) {
    if (!briefState.brief) briefState = await api('POST', `/projects/${PROJECT_ID}/design-brief/draft`, {});
    const briefId = briefState.brief.id;
    const version = briefState.currentVersion.version;
    briefState = await api('POST', `/design-briefs/${briefId}/confirm`, { expectedVersion: version, comment: 'F-01 最小试点 G1 确认' });
  }
  result.steps.designBrief = { briefId: briefState.brief.id, version: briefState.currentVersion.version, status: briefState.currentVersion.status, confirmedAt: briefState.currentVersion.confirmedAt || null };

  // 2. Directions / G2
  let dirState = await api('GET', `/projects/${PROJECT_ID}/directions`);
  if (!dirState.directions.some((d) => d.status === 'approved')) {
    if (!dirState.directions.some((d) => d.status === 'proposed')) dirState = await api('POST', `/projects/${PROJECT_ID}/directions/generate`, {});
    const pick = dirState.directions.find((d) => d.status === 'proposed') || dirState.directions[0];
    dirState = await api('POST', `/directions/${pick.id}/select`, { comment: 'F-01 最小试点 G2 选定' });
  }
  const approvedDir = dirState.directions.find((d) => d.status === 'approved');
  result.steps.directions = { count: dirState.directions.length, approvedId: approvedDir?.id || null, approvedTitle: approvedDir?.title || null, g2: dirState.g2 };

  // 3. New pilot brief + plan (template)
  const brief = await api('POST', '/briefs', { title: `F-01 最小试点任务单 ${new Date().toISOString().slice(0, 16)}`, projectId: PROJECT_ID });
  let planned = await api('POST', `/briefs/${brief.id}/plan`, {});
  if (!planned.items || planned.items.length === 0) throw new Error('任务单拆解后没有任务项');
  // Prefer a review-kind or first item; run 1 real model task
  const item = planned.items.find((i) => i.kind === 'review') || planned.items[0];
  result.steps.brief = { id: brief.id, planSource: planned.planSource, itemCount: planned.items.length, runItem: { id: item.id, title: item.title, kind: item.kind } };

  // 4. Real model run (via backend jobRunner; default provider/model)
  const runStartAt = Date.now();
  const startedRun = await api('POST', `/tasks/${item.id}/runs`, { idempotencyKey: `f01-${brief.id}-${Date.now()}` });
  let run = startedRun.run;
  while (['queued', 'running'].includes(run.status) && Date.now() - runStartAt < RUN_TIMEOUT_MS) {
    await sleep(3000);
    const fresh = await api('GET', `/task-runs/${run.id}`);
    run = fresh.run;
  }
  result.steps.run = {
    id: run.id, taskId: item.id, status: run.status, provider: run.provider, model: run.model, runNo: run.runNo,
    elapsedMs: Date.now() - runStartAt, cost: run.cost, outputText: String(run.output?.text || '').slice(0, 800),
    errorCode: run.errorCode || null, errorMessage: run.errorMessage || null
  };
  if (run.status !== 'succeeded') throw new Error(`真实模型运行未成功：${run.status} ${run.errorCode || ''} ${run.errorMessage || ''}`);

  // 5. Review approve
  const decided = await api('POST', `/review-queue/tasks/${item.id}/decide`, { decision: 'approve', comment: 'F-01 最小试点人工审核通过' });
  result.steps.review = decided;

  // 6. Report assemble + offline export
  const report = await api('POST', '/reports/assemble', { projectId: PROJECT_ID, title: 'F-01 Lindfield 最小试点汇报' });
  const exported = await api('POST', `/reports/${report.id}/export`, {});
  result.steps.report = { id: report.id, version: report.version, title: report.title, fileUrl: report.fileUrl, sections: (report.content?.sections || []).map((s) => s.key), exportUrl: exported.url, exportFiles: exported.files, manifestSources: exported.manifest?.sources?.length || 0, manifestLicenses: exported.manifest?.licenses?.length || 0 };

  // 7. Retro candidate (draft)
  const candidate = await api('POST', '/reports/retro', { projectId: PROJECT_ID });
  result.steps.retro = { id: candidate.id, name: candidate.name, status: candidate.status, projectId: candidate.projectId };

  result.elapsedMs = Date.now() - started;
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync('.tmp-f01-result.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
main().catch((err) => {
  console.error('PILOT_FAILED', err.message);
  if (err.data) console.error(JSON.stringify(err.data));
  process.exit(1);
});
