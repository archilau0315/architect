/**
 * 模型/媒体出口网关（阶段 B 骨架）
 * - 策略：本地能力直接放行；外部服务在 STUDIO_V2_EGRESS_GATEWAY 开启时必须持有有效同意
 * - 预检 preview 不产生外发；同意记录写入 kbit_consents；调用记录写入 kbit_model_calls
 * - 具体业务调用接入在 B-06 后续迭代完成（见外部调用盘点文档）
 */
const db = require('../db');
const flags = require('./featureFlags');

const PURPOSES = ['chat', 'vision', 'image', 'video', 'audio', 'search', 'skill_extract'];
const LOCAL_PROVIDERS = new Set(['local', 'local-synth', 'local-rules']);

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

const canonicalJson = (value) => JSON.stringify(canonical(value ?? null));

function isLocalProvider(provider) {
  return LOCAL_PROVIDERS.has(String(provider || '').toLowerCase());
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function findValidConsent(userId, { projectId, purpose, provider, model, scopeSummary }) {
  const [rows] = await db.query(
    `SELECT * FROM kbit_consents
      WHERE user_id = ? AND project_id = ? AND purpose = ? AND provider = ? AND model = ?
        AND status = 'granted'
        AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY id DESC LIMIT 20`,
    [userId, projectId, purpose, provider, model]
  );
  const targetScope = canonicalJson(scopeSummary);
  for (const row of rows) {
    const scope = parseJson(row.scope_summary_json, null);
    if (scopeSummary == null || canonicalJson(scope) === targetScope) return mapConsent(row);
  }
  return null;
}

function mapConsent(row) {
  return {
    id: Number(row.id),
    projectId: Number(row.project_id),
    taskRunId: row.task_run_id ? Number(row.task_run_id) : null,
    purpose: row.purpose,
    scopeSummary: parseJson(row.scope_summary_json, {}),
    provider: row.provider,
    model: row.model,
    isFreeEndpoint: row.is_free_endpoint === 1,
    feeEstimate: row.fee_estimate != null ? Number(row.fee_estimate) : null,
    currency: row.currency || null,
    status: row.status,
    grantedAt: row.granted_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at
  };
}

function validatePurpose(purpose) {
  if (!PURPOSES.includes(purpose)) throw bad('VALIDATION_FAILED', '不支持的用途', { fields: { purpose } });
}

async function previewConsent(userId, payload = {}) {
  const { projectId, taskRunId = null, purpose, provider = 'agnes', model = '', scopeSummary = {}, dataSummary = {}, isFreeEndpoint = false, feeEstimate = null, currency = 'CNY', fallbackFrom = null } = payload;
  validatePurpose(purpose);
  if (!projectId) throw bad('VALIDATION_FAILED', '缺少项目 ID', { fields: { projectId } });
  if (!model) throw bad('VALIDATION_FAILED', '缺少模型名称', { fields: { model } });
  if (!provider) throw bad('VALIDATION_FAILED', '缺少服务商', { fields: { provider } });

  const local = isLocalProvider(provider);
  const warnings = [];
  if (isFreeEndpoint) warnings.push('FREE_ENDPOINT_DATA_NOTICE');
  if (String(provider).toLowerCase() === 'pollinations') warnings.push('THIRD_PARTY_DEV_ONLY');
  if (fallbackFrom) warnings.push('FALLBACK_REQUIRES_CONSENT');
  const required = !local;
  const existing = required
    ? await findValidConsent(userId, { projectId, purpose, provider, model, scopeSummary })
    : null;

  return {
    required,
    projectId: Number(projectId),
    purpose,
    provider,
    model,
    isFreeEndpoint: Boolean(isFreeEndpoint),
    feeEstimate,
    currency,
    scopeSummary,
    dataSummary,
    warnings,
    enforcementEnabled: flags.isEnabled('EGRESS_GATEWAY'),
    existingConsentId: existing ? existing.id : null,
    taskRunId: taskRunId || null,
    fallbackFrom
  };
}

async function createConsent(userId, payload = {}) {
  const { projectId, taskRunId = null, purpose, provider, model, scopeSummary = {}, dataSummary = {}, isFreeEndpoint = false, feeEstimate = null, currency = 'CNY', decision = 'deny', ttlMinutes = 0, previewToken = null } = payload;
  validatePurpose(purpose);
  if (!projectId) throw bad('VALIDATION_FAILED', '缺少项目 ID');
  if (!provider || !model) throw bad('VALIDATION_FAILED', '缺少服务商或模型');
  if (!['grant', 'deny'].includes(decision)) throw bad('VALIDATION_FAILED', 'decision 只能是 grant 或 deny');
  if (previewToken) throw bad('VALIDATION_FAILED', 'previewToken 机制尚未启用');

  const status = decision === 'grant' ? 'granted' : 'denied';
  const ttl = Number(ttlMinutes) || 0;
  const [result] = await db.query(
    `INSERT INTO kbit_consents
       (user_id, project_id, task_run_id, purpose, scope_summary_json, data_summary_json,
        provider, model, is_free_endpoint, fee_estimate, currency, status, granted_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${ttl > 0 ? 'DATE_ADD(NOW(), INTERVAL ? MINUTE)' : 'NULL'})`,
    [
      userId, projectId, taskRunId || null, purpose, JSON.stringify(scopeSummary || {}), JSON.stringify(dataSummary || {}),
      provider, model, isFreeEndpoint ? 1 : 0, feeEstimate, currency, status,
      status === 'granted' ? new Date() : null,
      ...(ttl > 0 ? [ttl] : [])
    ]
  );
  const [rows] = await db.query('SELECT * FROM kbit_consents WHERE id = ? LIMIT 1', [result.insertId]);
  return mapConsent(rows[0]);
}

async function assertEgress(userId, params = {}) {
  if (isLocalProvider(params.provider)) return { allowed: true, mode: 'local', consentId: null };
  if (!flags.isEnabled('EGRESS_GATEWAY')) {
    return { allowed: true, mode: 'legacy', consentId: null, warning: 'EGRESS_GATEWAY_DISABLED' };
  }
  if (!params.projectId) {
    throw bad('CONSENT_REQUIRED', '需要项目上下文与数据外发同意后才能调用云模型', {
      required: true,
      purpose: params.purpose,
      provider: params.provider,
      model: params.model,
      warnings: ['PROJECT_REQUIRED_FOR_CONSENT'],
      scopeSummary: params.scopeSummary || {}
    });
  }
  const preview = await previewConsent(userId, params);
  const existing = await findValidConsent(userId, {
    projectId: params.projectId,
    purpose: params.purpose,
    provider: params.provider,
    model: params.model,
    scopeSummary: params.scopeSummary || {}
  });
  if (existing) return { allowed: true, mode: 'consent', consentId: existing.id };
  throw bad('CONSENT_REQUIRED', '需要先确认数据外发范围/服务商/模型/费用', preview);
}

async function listConsents(userId, projectId) {
  const [rows] = await db.query(
    'SELECT * FROM kbit_consents WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 100',
    [userId, projectId]
  );
  return rows.map(mapConsent);
}

async function revokeConsent(userId, id) {
  const [result] = await db.query(
    "UPDATE kbit_consents SET status = 'revoked', revoked_at = NOW() WHERE id = ? AND user_id = ? AND status = 'granted'",
    [id, userId]
  );
  return result.affectedRows > 0;
}

async function listModelCalls(userId, projectId) {
  const [rows] = await db.query(
    'SELECT * FROM kbit_model_calls WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 100',
    [userId, projectId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    taskRunId: row.task_run_id ? Number(row.task_run_id) : null,
    purpose: row.purpose,
    provider: row.provider,
    model: row.model,
    status: row.status,
    providerKey: row.provider,
    usage: parseJson(row.usage_json, null),
    costAmount: row.cost_amount != null ? Number(row.cost_amount) : null,
    costCurrency: row.cost_currency || null,
    fallbackOf: row.fallback_of ? Number(row.fallback_of) : null,
    errorCode: row.error_code || null,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at
  }));
}

async function startModelCall(userId, payload = {}) {
  const { projectId = null, taskRunId = null, purpose, provider, model, consentId = null, inputSummary = {}, fallbackOf = null, status = 'running', outputRef = null, usage = null, costAmount = null, costCurrency = null, errorCode = null, errorMessage = null } = payload;
  validatePurpose(purpose);
  if (!provider || !model) return null;
  try {
    const startedAt = status === 'running' ? new Date() : new Date();
    const finishedAt = status === 'running' ? null : new Date();
    const [result] = await db.query(
      `INSERT INTO kbit_model_calls
         (user_id, project_id, task_run_id, purpose, provider, model, consent_id, status,
          input_summary_json, output_ref_json, usage_json, cost_amount, cost_currency, fallback_of,
          error_code, error_message, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, projectId, taskRunId, purpose, provider, model, consentId, status,
        JSON.stringify(inputSummary || {}), outputRef ? JSON.stringify(outputRef) : null,
        usage ? JSON.stringify(usage) : null, costAmount, costCurrency, fallbackOf,
        errorCode, errorMessage ? String(errorMessage).slice(0, 500) : null, startedAt, finishedAt
      ]
    );
    return result.insertId;
  } catch {
    return null;
  }
}

async function finishModelCall(id, payload = {}) {
  if (!id) return;
  const { status = 'succeeded', outputRef = null, usage = null, costAmount = null, costCurrency = null, errorCode = null, errorMessage = null } = payload;
  try {
    await db.query(
      `UPDATE kbit_model_calls
          SET status = ?, output_ref_json = ?, usage_json = ?, cost_amount = ?, cost_currency = ?,
              error_code = ?, error_message = ?, finished_at = NOW()
        WHERE id = ?`,
      [
        status, outputRef ? JSON.stringify(outputRef) : null, usage ? JSON.stringify(usage) : null,
        costAmount, costCurrency, errorCode, errorMessage ? String(errorMessage).slice(0, 500) : null, id
      ]
    );
  } catch {
    /* 记录失败不影响业务 */
  }
}

async function recordModelCall(userId, payload = {}) {
  const id = await startModelCall(userId, { ...payload, status: payload.status || 'succeeded' });
  return id;
}

module.exports = {
  PURPOSES,
  isLocalProvider,
  canonicalJson,
  previewConsent,
  createConsent,
  assertEgress,
  findValidConsent,
  listConsents,
  revokeConsent,
  listModelCalls,
  startModelCall,
  finishModelCall,
  recordModelCall
};
