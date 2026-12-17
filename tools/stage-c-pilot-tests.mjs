#!/usr/bin/env node
/**
 * Stage C-05 验收：真实 knowlage 目录 → 只读授权 → 导入/检索/引用 → 技能候选/G4 → 撤销授权
 * 用法：node tools/stage-c-pilot-tests.mjs（测试库；只读导入 E:\test\knowlage，结束后清理）
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
const KNOWLAGE = 'E:\\test\\knowlage';
process.env.DB_DATABASE = TEST_DB;
process.env.IMPORT_ROOTS = KNOWLAGE;
process.env.STUDIO_V2_SOURCE_GRANTS = 'true';
process.env.STUDIO_V2_SKILL_GOVERNANCE = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const grants = require('../backend/services/sourceGrantService');
const governance = require('../backend/services/skillGovernanceService');
const knowledge = require('../backend/services/knowledgeService');
const runImport = require('../backend/services/knowledgeImportService').runImport;
const skillService = require('../backend/services/skillService');
const USER = 'stagec-pilot-user';

async function cleanup() {
  for (const t of ['kbit_knowledge_chunks', 'kbit_knowledge_assets', 'kbit_knowledge_import_files', 'kbit_source_grants', 'kbit_skill_runs', 'kbit_skill_versions', 'kbit_skill_candidates', 'kbit_knowledge_skills', 'kbit_reviews', 'kbit_audit_logs']) {
    await db.query(`DELETE FROM ${t} WHERE user_id = ?`, [USER]).catch(() => {});
  }
  await db.query('DELETE FROM kbit_knowledge_sources WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  let projectId = null;
  try {
    await cleanup();
    check('真实 knowlage 目录存在', fs.existsSync(KNOWLAGE));
    const [p] = await db.query('INSERT INTO kbit_studio_projects (user_id, name, root_path) VALUES (?, ?, ?)', [USER, 'C05 阶段 C 试点', KNOWLAGE]);
    projectId = p.insertId;

    let blocked = null;
    try { await grants.requireActiveGrant(USER, projectId, KNOWLAGE); } catch (err) { blocked = err; }
    check('未授权时导入被拒绝', blocked?.code === 'SOURCE_GRANT_REQUIRED');
    const grant = await grants.createGrant(USER, projectId, { rootPath: KNOWLAGE });
    check('创建真实目录只读授权', grant.status === 'active' && grant.rootPath === path.resolve(KNOWLAGE));

    const imported = await runImport({ userId: USER, projectId, root: KNOWLAGE });
    check('授权后导入真实 knowlage 资料', imported.imported >= 1, JSON.stringify(imported));
    const sources = await knowledge.listSources(USER, projectId);
    check('来源均关联授权且可列出', sources.length >= 1 && sources.every((s) => s.grantId === grant.id && s.grantStatus === 'active'), `sources=${sources.length}`);

    const detail = await knowledge.getSource(USER, sources[0].id);
    check('真实来源可读取片段', detail.chunks.length >= 1);
    const chunkText = String(detail.chunks[0].content || '').replace(/\s+/g, ' ').trim();
    const query = chunkText.slice(0, Math.min(10, chunkText.length));
    const found = await knowledge.search(USER, query, projectId);
    check('真实资料检索命中并带引用', found.results.length >= 1 && Boolean(found.results[0].citation?.chunkId), `query=${query}`);

    const candidate = await governance.createCandidate(USER, {
      name: 'C05 设计说明结构', kind: 'template', triggerKind: 'plan', roleKey: 'layout',
      content: '设计说明七段结构：项目概况、场地与限制、设计策略、空间与功能、材料与构造、可持续与合规、待确认事项。',
      rules: [{ type: 'contains', value: '待确认事项', message: '缺少待确认事项' }]
    });
    await governance.submitCandidate(USER, candidate.id);
    const reviewed = await governance.reviewCandidate(USER, candidate.id, { decision: 'approve', comment: 'C05 试点' });
    check('候选批准后生成草稿技能', reviewed.skillId > 0 && (await skillService.listSkills(USER)).some((s) => s.id === reviewed.skillId && s.status === 'draft'));
    const versions = await governance.listVersions(USER, reviewed.skillId);
    check('候选转技能生成 v1 草稿版本', versions.length === 1 && versions[0].status === 'draft');

    const approved = await governance.approveVersion(USER, versions[0].id, { comment: 'C05 G4 验收' });
    const liveSkill = (await skillService.listSkills(USER)).find((s) => s.id === reviewed.skillId);
    check('G4 通过后技能发布', approved.status === 'published' && liveSkill?.status === 'published' && liveSkill?.version === 1);
    const [reviews] = await db.query("SELECT gate, status, target_type FROM kbit_reviews WHERE user_id = ?", [USER]);
    check('G4 审核记录存在', reviews.length === 1 && reviews[0].gate === 'g4' && reviews[0].status === 'approved' && reviews[0].target_type === 'skill_version');

    const context = await knowledge.buildContext(USER, query, { kind: 'plan', roleKey: 'layout' });
    check('上下文含真实引用', context.citations.length >= 1 && Boolean(context.citations[0].chunkId));
    check('上下文含已发布技能与命中原因', context.skills.some((s) => s.name === 'C05 设计说明结构' && Boolean(s.reason)), JSON.stringify(context.skills));
    const applied = await skillService.applySkills(USER, { kind: 'plan', roleKey: 'layout', text: '设计说明：项目概况、场地与限制、设计策略、空间与功能、材料与构造、可持续与合规、待确认事项。' });
    check('技能规则在真实流程中可验证', applied.results.find((r) => r.name === 'C05 设计说明结构')?.pass === true);

    const revoked = await grants.revokeGrant(USER, grant.id);
    check('撤销目录授权', revoked.status === 'revoked');
    const afterSearch = await knowledge.search(USER, query, projectId);
    check('撤销后检索不再命中', afterSearch.results.length === 0);
    const afterSources = await knowledge.listSources(USER, projectId);
    check('撤销后来源不可见', afterSources.length === 0);
    check('撤销不影响已发布技能', (await skillService.listSkills(USER)).some((s) => s.id === reviewed.skillId && s.status === 'published'));
    let hidden = false;
    try { await knowledge.getSource(USER, sources[0].id); } catch (err) { hidden = err.code === 'SOURCE_NOT_FOUND'; }
    check('撤销后来源详情不可读取', hidden);
    const [audits] = await db.query("SELECT action FROM kbit_audit_logs WHERE user_id = ?", [USER]);
    check('审计含授权/技能/撤销记录', ['source_grant.created', 'source_grant.revoked', 'skill_version.approved'].every((a) => audits.some((x) => x.action === a)));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage C-05（阶段 C 试点）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
