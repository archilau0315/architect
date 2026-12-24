/**
 * Key 告警投递：邮件 + Webhook
 *
 * 配置（服务器环境变量）：
 * - KEY_ALERT_EMAIL：收件人，逗号分隔；缺省回退 ALERT_EMAIL / SMTP_FROM
 * - KEY_ALERT_WEBHOOK_URL：POST JSON 的地址
 *
 * 未配置任何通道时静默跳过，不影响站内告警。
 */
const db = require('../db');
const mailService = require('./mailService');

const TIMEOUT_MS = 8000;

function emailRecipients() {
  const raw = process.env.KEY_ALERT_EMAIL || process.env.ALERT_EMAIL || process.env.SMTP_FROM || '';
  return String(raw).split(',').map((item) => item.trim()).filter(Boolean);
}

function webhookUrl() {
  return String(process.env.KEY_ALERT_WEBHOOK_URL || '').trim();
}

function isEnabled() {
  return emailRecipients().length > 0 || Boolean(webhookUrl());
}

function subjectFor(alert) {
  const level = alert.level === 'critical' ? '严重' : '提醒';
  return `[KBITAI] ${level} · ${alert.providerKey} 用量告警`;
}

function htmlFor(alert) {
  return `
    <div style="font-family:-apple-system,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#16181b">
      <h2 style="margin:0 0 4px;font-size:18px">API Key 用量告警</h2>
      <p style="margin:0 0 16px;color:#6e757e;font-size:12px">KBITAI · 只监控用量，不涉及计费</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr><td style="padding:8px 0;color:#6e757e;width:88px">厂商</td><td>${alert.providerKey}</td></tr>
        <tr><td style="padding:8px 0;color:#6e757e">级别</td><td>${alert.level === 'critical' ? '严重' : '提醒'}</td></tr>
        <tr><td style="padding:8px 0;color:#6e757e">日期</td><td>${alert.day}</td></tr>
        <tr><td style="padding:8px 0;color:#6e757e">说明</td><td>${alert.message}</td></tr>
      </table>
      <p style="margin-top:20px;font-size:12px;color:#6e757e">进入「API 用量」页查看详情并确认告警。</p>
    </div>
  `;
}

async function logDelivery(alert, channel, ok, statusCode, error) {
  if (!alert.id) return;
  try {
    await db.query(
      `INSERT INTO kbit_key_alert_deliveries (alert_id, user_id, channel, ok, status_code, error)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [alert.id, alert.userId, channel, ok ? 1 : 0, statusCode || null, error ? String(error).slice(0, 500) : null]
    );
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') console.warn('[KeyAlert] 投递记录失败:', err.message);
  }
}

async function deliver(alert) {
  const results = [];

  const recipients = emailRecipients();
  if (recipients.length > 0) {
    let ok = false;
    let error = null;
    try {
      ok = await mailService.sendEmail(recipients.join(','), subjectFor(alert), htmlFor(alert));
      if (!ok) error = 'SMTP 发送失败';
    } catch (err) {
      error = err.message || 'SMTP 异常';
    }
    results.push({ channel: 'email', ok, error });
    await logDelivery(alert, 'email', ok, null, error);
  }

  const url = webhookUrl();
  if (url) {
    let ok = false;
    let status = null;
    let error = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          event: 'key_alert',
          alertId: alert.id || null,
          userId: alert.userId,
          providerKey: alert.providerKey,
          level: alert.level,
          kind: alert.kind,
          message: alert.message,
          day: alert.day
        })
      });
      status = response.status;
      ok = response.ok;
      if (!ok) error = `HTTP ${response.status}`;
    } catch (err) {
      error = err.name === 'AbortError' ? 'Webhook 超时' : err.message;
    } finally {
      clearTimeout(timer);
    }
    results.push({ channel: 'webhook', ok, status, error });
    await logDelivery(alert, 'webhook', ok, status, error);
  }

  if (results.length === 0) {
    results.push({ channel: 'none', ok: false, error: '未配置邮件或 Webhook' });
  }
  return results;
}

async function sendTest(userId) {
  return deliver({
    id: 0,
    userId,
    providerKey: 'test-provider',
    level: 'warn',
    kind: 'test',
    message: '这是一条测试告警：如果你收到它，说明通道配置正常。',
    day: new Date().toISOString().slice(0, 10)
  });
}

module.exports = { deliver, sendTest, isEnabled };
