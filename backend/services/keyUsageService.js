/**
 * API Key 用量监控与报警（不做计费）
 *
 * 记录：每个 Key 每天的请求数、错误数、输入/输出 token、累计耗时
 * 报警：token / 请求数到 80% 与 100%，错误率超阈值（当天去重）
 * 原则：监控失败绝不影响任务执行，所有写入都可降级。
 */
const db = require('../db');
const keyAlertNotifier = require('./keyAlertNotifier');

const DEFAULT_ERROR_RATE = 20;
const WARN_RATIO = 0.8;

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') return { input: 0, output: 0 };
  const input = num(usage.promptTokens ?? usage.prompt_tokens ?? usage.input_tokens ?? usage.inputTokens);
  const output = num(usage.completionTokens ?? usage.completion_tokens ?? usage.output_tokens ?? usage.outputTokens);
  return { input, output };
}

async function record({ userId, keyId, providerKey, ok, usage, latencyMs }) {
  if (!userId || keyId === undefined || keyId === null || !providerKey) return;
  const { input, output } = normalizeUsage(usage);
  const errors = ok ? 0 : 1;
  const latency = num(latencyMs);

  try {
    await db.query(
      `INSERT INTO kbit_key_usage_daily
         (user_id, key_id, provider_key, day, requests, errors, input_tokens, output_tokens, latency_ms, last_used_at)
       VALUES (?, ?, ?, CURDATE(), 1, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         requests = requests + 1,
         errors = errors + VALUES(errors),
         input_tokens = input_tokens + VALUES(input_tokens),
         output_tokens = output_tokens + VALUES(output_tokens),
         latency_ms = latency_ms + VALUES(latency_ms),
         last_used_at = NOW()`,
      [userId, keyId, providerKey, errors, input, output, latency]
    );
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') console.warn('[KeyUsage] 写用量失败:', err.message);
    return;
  }

  if (keyId !== 0) {
  try {
    await evaluate(userId, keyId, providerKey);
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') console.warn('[KeyUsage] 告警评估失败:', err.message);
  }
}
}

async function evaluate(userId, keyId, providerKey) {
  const [rows] = await db.query(
    `SELECT u.requests, u.errors, u.input_tokens, u.output_tokens,
            l.daily_tokens, l.daily_requests, l.error_rate_pct, l.alerts_enabled
       FROM kbit_key_usage_daily u
       LEFT JOIN kbit_key_limits l ON l.key_id = u.key_id
      WHERE u.key_id = ? AND u.day = CURDATE()
      LIMIT 1`,
    [keyId]
  );
  if (rows.length === 0) return;

  const row = rows[0];
  if (row.alerts_enabled === 0) return;

  const totalTokens = Number(row.input_tokens) + Number(row.output_tokens);
  const requests = Number(row.requests);
  const errors = Number(row.errors);
  const dailyTokens = Number(row.daily_tokens) || 0;
  const dailyRequests = Number(row.daily_requests) || 0;
  const errorRatePct = Number.isFinite(Number(row.error_rate_pct)) ? Number(row.error_rate_pct) : DEFAULT_ERROR_RATE;

  const checks = [];

  if (dailyTokens > 0) {
    const ratio = totalTokens / dailyTokens;
    if (ratio >= 1) {
      checks.push({ level: 'critical', kind: 'tokens_100', message: `${providerKey} 今日 token 已达上限（${totalTokens}/${dailyTokens}）` });
    } else if (ratio >= WARN_RATIO) {
      checks.push({ level: 'warn', kind: 'tokens_80', message: `${providerKey} 今日 token 已用 ${Math.round(ratio * 100)}%（${totalTokens}/${dailyTokens}）` });
    }
  }

  if (dailyRequests > 0) {
    const ratio = requests / dailyRequests;
    if (ratio >= 1) {
      checks.push({ level: 'critical', kind: 'requests_100', message: `${providerKey} 今日请求数已达上限（${requests}/${dailyRequests}）` });
    } else if (ratio >= WARN_RATIO) {
      checks.push({ level: 'warn', kind: 'requests_80', message: `${providerKey} 今日请求已用 ${Math.round(ratio * 100)}%（${requests}/${dailyRequests}）` });
    }
  }

  if (requests >= 5) {
    const rate = (errors / requests) * 100;
    if (rate >= errorRatePct) {
      checks.push({ level: 'warn', kind: 'error_rate', message: `${providerKey} 今日错误率 ${rate.toFixed(1)}%，超过阈值 ${errorRatePct}%` });
    }
  }

  for (const alert of checks) {
    await db.query(
      `INSERT IGNORE INTO kbit_key_alerts
         (user_id, key_id, provider_key, level, kind, message, day, acknowledged)
       VALUES (?, ?, ?, ?, ?, ?, CURDATE(), 0)`,
      [userId, keyId, providerKey, alert.level, alert.kind, alert.message.slice(0, 500)]
    );
  }
}

async function summary(userId) {
  const [keys] = await db.query(
    `SELECT k.id AS key_id, k.provider_key, k.key_hint, k.status,
            l.daily_tokens, l.daily_requests, l.error_rate_pct, l.alerts_enabled,
            COALESCE(u.requests, 0) AS requests,
            COALESCE(u.errors, 0) AS errors,
            COALESCE(u.input_tokens, 0) + COALESCE(u.output_tokens, 0) AS tokens,
            u.last_used_at
       FROM kbit_user_api_keys k
       LEFT JOIN kbit_key_limits l ON l.key_id = k.id
       LEFT JOIN kbit_key_usage_daily u ON u.key_id = k.id AND u.day = CURDATE()
      WHERE k.user_id = ?
      ORDER BY k.updated_at DESC`,
    [userId]
  );

  if (process.env.OPENROUTER_API_KEY && !keys.some((row) => row.provider_key === 'openrouter')) {
    const [envUsage] = await db.query(
      'SELECT requests, errors, input_tokens + output_tokens AS tokens, last_used_at FROM kbit_key_usage_daily WHERE user_id = ? AND key_id = 0 AND day = CURDATE() LIMIT 1',
      [userId]
    );
    const envRow = envUsage[0] || {};
    keys.push({
      key_id: 0,
      provider_key: 'openrouter',
      key_hint: 'env',
      status: 'active',
      daily_tokens: null,
      daily_requests: null,
      error_rate_pct: null,
      alerts_enabled: 0,
      requests: envRow.requests || 0,
      errors: envRow.errors || 0,
      tokens: envRow.tokens || 0,
      last_used_at: envRow.last_used_at || null
    });
  }

  const [series] = await db.query(
    `SELECT key_id, day, requests, errors, input_tokens + output_tokens AS tokens
       FROM kbit_key_usage_daily
      WHERE user_id = ? AND day >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
      ORDER BY day ASC`,
    [userId]
  );

  const byKey = new Map();
  series.forEach((row) => {
    const key = String(row.key_id);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({
      day: row.day instanceof Date ? row.day.toISOString().slice(0, 10) : String(row.day).slice(0, 10),
      requests: Number(row.requests) || 0,
      errors: Number(row.errors) || 0,
      tokens: Number(row.tokens) || 0
    });
  });

  const [alerts] = await db.query(
    `SELECT id, key_id, provider_key, level, kind, message, day, acknowledged, created_at
       FROM kbit_key_alerts
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 30`,
    [userId]
  );

  return {
    keys: keys.map((row) => ({
      keyId: Number(row.key_id),
      providerKey: row.provider_key,
      hint: row.key_hint,
      status: row.status,
      requests: Number(row.requests) || 0,
      errors: Number(row.errors) || 0,
      tokens: Number(row.tokens) || 0,
      lastUsedAt: row.last_used_at,
      limits: {
        dailyTokens: Number(row.daily_tokens) || 0,
        dailyRequests: Number(row.daily_requests) || 0,
        errorRatePct: Number.isFinite(Number(row.error_rate_pct)) ? Number(row.error_rate_pct) : DEFAULT_ERROR_RATE,
        alertsEnabled: row.alerts_enabled !== 0
      },
      series: byKey.get(String(row.key_id)) || []
    })),
    alerts: alerts.map((row) => ({
      id: Number(row.id),
      keyId: Number(row.key_id),
      providerKey: row.provider_key,
      level: row.level,
      kind: row.kind,
      message: row.message,
      day: row.day instanceof Date ? row.day.toISOString().slice(0, 10) : String(row.day).slice(0, 10),
      acknowledged: row.acknowledged !== 0,
      createdAt: row.created_at
    }))
  };
}

async function setLimits(userId, keyId, limits = {}) {
  const [rows] = await db.query(
    'SELECT id FROM kbit_user_api_keys WHERE id = ? AND user_id = ? LIMIT 1',
    [keyId, userId]
  );
  if (rows.length === 0) {
    const err = new Error('密钥不存在或无权访问');
    err.code = 'KEY_NOT_FOUND';
    throw err;
  }

  const dailyTokens = Math.max(0, Number(limits.dailyTokens) || 0);
  const dailyRequests = Math.max(0, Number(limits.dailyRequests) || 0);
  const errorRatePct = Math.min(100, Math.max(1, Number(limits.errorRatePct) || DEFAULT_ERROR_RATE));
  const alertsEnabled = limits.alertsEnabled === false ? 0 : 1;

  await db.query(
    `INSERT INTO kbit_key_limits (key_id, user_id, daily_tokens, daily_requests, error_rate_pct, alerts_enabled)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       daily_tokens = VALUES(daily_tokens),
       daily_requests = VALUES(daily_requests),
       error_rate_pct = VALUES(error_rate_pct),
       alerts_enabled = VALUES(alerts_enabled)`,
    [keyId, userId, dailyTokens, dailyRequests, errorRatePct, alertsEnabled]
  );
}

async function acknowledgeAlert(userId, alertId) {
  const [result] = await db.query(
    'UPDATE kbit_key_alerts SET acknowledged = 1 WHERE id = ? AND user_id = ?',
    [alertId, userId]
  );
  return result.affectedRows > 0;
}

module.exports = { record, summary, setLimits, acknowledgeAlert };
