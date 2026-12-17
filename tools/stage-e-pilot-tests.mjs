#!/usr/bin/env node
/**
 * Stage E-05 验收：真实 knowlage 资料 + 标签 + 素材版本 + 汇报装配/离线包 + 技能指标/退役/复盘候选
 * 用法：node tools/stage-e-pilot-tests.mjs（测试库；只读导入 E:\test\knowlage，结束后清理）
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
delete process.env.STUDIO_V2_SKILL_GOVERNANCE;
const KNOWLAGE = 'E:\\test\\knowlage';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const knowledge = require('../backend/services/knowledgeService');
const tags = require('../backend/services/assetTagService');
const artifacts = require('../backend/services/artifactService');
const reports = require('../backend/services/reportService');
const skillService = require('../backend/services/skillService');
const governance = require('../backend/services/skillGovernanceService');
const retro = require('../backend/services/retroService');
const { STUDIO_DIR } = require('../backend/services/studioAssets');
const USER = 'stage-e-pilot-user';
const files = [];
let projectId = null;

async function cleanup() {
  await db.query('DELETE FROM kbit_report_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_candidates WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_skill_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_skills WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_feedback WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_asset_tags WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_artifact_links WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_artifact_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_artifacts WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_assets WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_reviews WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_audit_logs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
  for (const f of files) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {} }
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'E05 阶段 E 试点')", [USER]);
    projectId = p.insertId;

    let imported = 0;
    for (const name of fs.readdirSync(KNOWLAGE).filter((n) => /\.md$/i.test(n))) {
      await knowledge.ingestFile({ userId: USER, projectId, buffer: fs.readFileSync(path.join(KNOWLAGE, name)), filename: name, mime: 'text/markdown' });
      imported += 1;
    }
    const sources = await knowledge.listSources(USER, projectId);
    check('真实 knowlage 资料导入', imported >= 1 && sources.length === imported, `imported=${imported} sources=${sources.length}`);
    check('真实资料可检索', (await knowledge.search(USER, '设计', projectId)).results.length > 0);

    const [media] = await db.query(
      "INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, '/api/upload/studio/e05-case.jpg', 'text-to-image', '现代庭院住宅', 'pollinations')",
      [USER, projectId]
    );
    const tag = await tags.addTag(USER, { assetType: 'project_media', assetId: media.insertId, tagGroup: 'style', tag: '现代', license: 'CC-BY' });
    check('素材打标签（含许可）', tag.tag === '现代' && tag.license === 'CC-BY');

    const arts = await artifacts.listArtifacts(USER, projectId);
    check('新素材自动生成产物版本', arts.length === 1 && arts[0].versions.length === 1);
    const v2 = await artifacts.addVersion(USER, arts[0].id, { fileUrl: '/api/upload/studio/e05-case-v2.jpg', prompt: '第二版', provider: 'agnes' });
    const artDetail = await artifacts.getArtifact(USER, arts[0].id);
    check('素材追加版本保留旧版本', artDetail.versions.length === 2 && artDetail.currentVersion === 2 && Boolean(v2.id));
    await artifacts.addLink(USER, v2.id, { refType: 'task_run', refId: 1, note: 'E05 试点' });
    const artWithLinks = await artifacts.getArtifact(USER, arts[0].id);
    check('素材版本挂来源链接', artWithLinks.versions.find((v) => v.id === v2.id).links.some((l) => l.refType === 'task_run'));

    const r1 = await reports.assembleReport(USER, projectId, { title: 'E05 汇报' });
    files.push(path.join(STUDIO_DIR, path.basename(String(r1.fileUrl).split('?')[0])));
    check('汇报装配含真实来源与许可', r1.content.sections.find((s) => s.key === 'sources').content.length > 0 && r1.content.licenses.length === 1);
    const r2 = await reports.updateSection(USER, r1.id, { section: 'tasks', content: '人工修改：待确认事项已复核' });
    files.push(path.join(STUDIO_DIR, path.basename(String(r2.fileUrl).split('?')[0])));
    const diff = await reports.compareReports(USER, projectId, 1, 2);
    check('汇报局部修改生成 v2 且可比较', r2.version === 2 && diff.changed === true);
    const exp = await reports.exportReportZip(USER, r2.id);
    files.push(path.join(STUDIO_DIR, path.basename(String(exp.url).split('?')[0])));
    check('汇报离线包含来源/许可 manifest', exp.manifest.sources.length === sources.length && exp.manifest.licenses.length === 1 && fs.existsSync(files[files.length - 1]));

    const skill = await skillService.createSkill(USER, { name: 'E05 试点技能', kind: 'checklist', content: '试点检查', triggerKind: 'review' });
    await db.query("INSERT INTO kbit_skill_runs (user_id, skill_id, task_kind, result, detail) VALUES (?, ?, 'review', 'pass', 'ok')", [USER, skill.id]);
    await db.query("INSERT INTO kbit_skill_runs (user_id, skill_id, task_kind, result, detail) VALUES (?, ?, 'review', 'fail', 'missing')", [USER, skill.id]);
    const metrics = await governance.listSkillMetrics(USER);
    const metric = metrics.find((m) => m.id === skill.id);
    check('技能指标（运行/通过/通过率）', metric && metric.runCount === 2 && metric.passRuns === 1 && metric.passRate === 0.5);
    await governance.retireSkill(USER, skill.id);
    check('技能退役后不参与匹配', !(await skillService.listSkillsForTask(USER, { kind: 'review' })).some((s) => s.id === skill.id));
    await governance.restoreSkill(USER, skill.id);
    const [restored] = await db.query('SELECT status FROM kbit_knowledge_skills WHERE id = ?', [skill.id]);
    check('技能恢复启用', restored[0].status === 'published');

    await db.query("INSERT INTO kbit_task_feedback (user_id, project_id, verdict, comment) VALUES (?, ?, 'reject', '待确认：层高需复核')", [USER, projectId]);
    const candidate = await retro.generateRetroCandidate(USER, projectId);
    check('复盘生成技能候选（含项目/反馈/待确认）', candidate.status === 'draft' && candidate.projectId === projectId && candidate.content.content.includes('E05 阶段 E 试点') && candidate.content.content.includes('待确认'));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage E-05（阶段 E 试点）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
