/**
 * 从知识资料抽取候选技能（草稿），需人工评审后发布
 */
const db = require('../db');
const { chooseProvider } = require('./modelPicker');
const providerRegistry = require('./providerRegistry');
const adapters = require('../providers');
const { decrypt } = require('./keyVault');
const skillService = require('./skillService');
const egress = require('./egressGateway');
const flags = require('./featureFlags');
const governance = require('./skillGovernanceService');
const crypto = require('crypto');

function promptHash(text) {
  return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16);
}

const TRIGGERS = ['program', 'plan', 'outline', 'site', 'materials', 'slides', 'research', 'strategy', 'visual', 'page', 'review', 'drawings'];
const ROLES = ['strategist', 'visual', 'storyboard', 'layout', 'frontend'];
const KINDS = ['style', 'checklist', 'template', 'fact'];

function parseJsonLoose(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function getApiKey(userId, providerKey) {
  if (providerKey === 'openrouter' && process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  const [rows] = await db.query(
    'SELECT key_cipher, key_iv, key_tag FROM kbit_user_api_keys WHERE user_id = ? AND provider_key = ? ORDER BY updated_at DESC LIMIT 1',
    [userId, providerKey]
  );
  if (!rows[0]) return null;
  return decrypt({ cipher: rows[0].key_cipher, iv: rows[0].key_iv, tag: rows[0].key_tag });
}

async function extractSkillFromSource(userId, sourceId, projectId = null) {
  const [sources] = await db.query(
    'SELECT id, project_id, name, kind FROM kbit_knowledge_sources WHERE id = ? AND user_id = ? LIMIT 1',
    [sourceId, userId]
  );
  if (!sources[0]) throw Object.assign(new Error('资料不存在或无权访问'), { code: 'SOURCE_NOT_FOUND' });

  const [chunks] = await db.query(
    'SELECT content FROM kbit_knowledge_chunks WHERE source_id = ? ORDER BY id ASC LIMIT 20',
    [sourceId]
  );
  const excerpt = chunks.map((row) => row.content).join('\n').slice(0, 6000);
  if (!excerpt) throw Object.assign(new Error('该资料没有可用的文本片段'), { code: 'EMPTY_SOURCE' });

  const target = await chooseProvider(userId, null);
  if (!target) throw Object.assign(new Error('还没有可用的对话模型，请先在模型市场配置 Key'), { code: 'NO_MODEL' });
  const provider = await providerRegistry.getProvider(target.providerKey, userId);
  const apiKey = await getApiKey(userId, target.providerKey);
  if (!provider || !apiKey) throw Object.assign(new Error('模型密钥不可用'), { code: 'NO_MODEL' });

  const system = [
    '你是设计工作室的知识管理员。把下面资料提炼成一条可复用技能，只输出 JSON，不要解释。',
    'JSON 字段：name（≤20字）、kind（style|checklist|template|fact）、content（≤200字，可执行规则）、',
    `triggerKind（可为空或 ${TRIGGERS.join('|')}）、roleKey（可为空或 ${ROLES.join('|')}）、`,
    'rules（数组，每项 {type: contains|notContains|regex|min, value, message}，可检查的规则，最多 5 条）、',
    'procedure（字符串数组，最多 5 步）、tools（字符串数组，可为空）。',
    '资料没有的规范不要编造；不确定就用空数组或空字符串。'
  ].join('\n');
  const scopeSummary = {
    operation: 'skill_extract',
    sourceId: Number(sourceId),
    sourceName: String(sources[0].name || '').slice(0, 80),
    excerptChars: excerpt.length,
    promptChars: excerpt.length,
    promptHash: promptHash(excerpt)
  };
  const projectContextId = projectId || sources[0].project_id || null;
  const gate = await egress.assertEgress(userId, {
    projectId: projectContextId,
    purpose: 'skill_extract',
    provider: target.providerKey,
    model: target.model,
    scopeSummary
  });
  const callId = await egress.startModelCall(userId, {
    projectId: projectContextId,
    purpose: 'skill_extract',
    provider: target.providerKey,
    model: target.model,
    consentId: gate.consentId || null,
    inputSummary: scopeSummary
  });
  let result;
  try {
    result = await adapters.chat(provider, apiKey, {
      model: target.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `资料名称：${sources[0].name}\n资料片段：\n${excerpt}` }
      ],
      temperature: 0.2,
      maxTokens: 1500,
      jsonMode: true
    });
    await egress.finishModelCall(callId, { status: 'succeeded', outputRef: { kind: 'skill_draft', chars: String(result?.text || '').length } });
  } catch (err) {
    await egress.finishModelCall(callId, { status: 'failed', errorCode: err.code || 'SKILL_EXTRACT_FAILED', errorMessage: err.message });
    throw err;
  }

  const draft = parseJsonLoose(result.text) || {};
  const name = String(draft.name || sources[0].name).slice(0, 40);
  const content = String(draft.content || excerpt.slice(0, 160)).slice(0, 500);
  const rules = (Array.isArray(draft.rules) ? draft.rules : [])
    .filter((rule) => rule && ['contains', 'notContains', 'regex', 'min'].includes(rule.type))
    .slice(0, 5)
    .map((rule) => ({ type: rule.type, value: rule.value, message: String(rule.message || '') }));
  const triggerKind = TRIGGERS.includes(draft.triggerKind) ? draft.triggerKind : null;
  const roleKey = ROLES.includes(draft.roleKey) ? draft.roleKey : null;

  const payload = {
    name: `候选 · ${name}`,
    kind: KINDS.includes(draft.kind) ? draft.kind : 'style',
    content,
    triggerKind,
    roleKey,
    rules,
    procedure: Array.isArray(draft.procedure) ? draft.procedure.slice(0, 5) : [],
    tools: Array.isArray(draft.tools) ? draft.tools.slice(0, 5) : [],
    sourceRefs: [{ type: 'source', id: Number(sourceId), name: sources[0].name }],
    status: 'draft'
  };

  if (flags.isEnabled('SKILL_GOVERNANCE')) {
    const candidate = await governance.createCandidate(userId, { ...payload, projectId: projectContextId });
    return { skillId: null, candidateId: candidate.id, draft: { name, kind: draft.kind, content, triggerKind, roleKey, rules } };
  }

  const created = await skillService.createSkill(userId, payload);
  return { skillId: created.id, draft: { name, kind: draft.kind, content, triggerKind, roleKey, rules } };
}

module.exports = { extractSkillFromSource };
