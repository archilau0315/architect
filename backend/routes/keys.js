/**
 * 用户自带密钥接口（只进不出）
 * 挂载：/api/keys
 *
 * 安全约定：
 * - 接收明文 Key 只在内存中加密一次，接口永不回显明文；
 * - 列表只返回掩码与状态；
 * - 连通性自测在服务端解密后发起，不经过前端。
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireStudioUser } = require('../services/studioAuth');
const providerRegistry = require('../services/providerRegistry');
const keyVault = require('../services/keyVault');
const keyUsage = require('../services/keyUsageService');
const adapters = require('../providers');

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

// 我的密钥列表（掩码）
router.get('/', requireStudioUser, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT provider_key, label, key_hint, status, last_checked_at, last_error, updated_at
       FROM kbit_user_api_keys WHERE user_id = ? ORDER BY updated_at DESC`,
      [req.studioUser.userId]
    );
    res.json({
      keys: rows.map((row) => ({
        providerKey: row.provider_key,
        label: row.label,
        hint: row.key_hint,
        status: row.status,
        lastCheckedAt: row.last_checked_at,
        lastError: row.last_error,
        updatedAt: row.updated_at
      }))
    });
  } catch (err) {
    console.error('[Keys] 列表查询失败:', err.message);
    res.status(500).json({ error: { code: 'KEY_LIST_FAILED', message: '密钥列表加载失败，请确认数据库已迁移' } });
  }
});

// 保存/更新密钥
router.post('/', requireStudioUser, async (req, res) => {
  const providerKey = String(req.body?.providerKey || '').trim();
  const apiKey = String(req.body?.apiKey || '').trim();
  const label = String(req.body?.label || '').trim().slice(0, 100) || null;
  if (!providerKey) return fail(res, 400, 'PROVIDER_REQUIRED', '请选择厂商');
  if (apiKey.length < 8) return fail(res, 400, 'KEY_INVALID', '密钥格式不正确（长度过短）');

  try {
    const provider = await providerRegistry.getProvider(providerKey, req.studioUser.userId);
    if (!provider) return fail(res, 404, 'PROVIDER_NOT_FOUND', '厂商不存在');

    const encrypted = keyVault.encrypt(apiKey);
    const hint = keyVault.maskHint(apiKey);

    await db.query(
      `INSERT INTO kbit_user_api_keys
        (user_id, provider_key, label, key_cipher, key_iv, key_tag, key_hint, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'unchecked')
       ON DUPLICATE KEY UPDATE
         label = VALUES(label),
         key_cipher = VALUES(key_cipher),
         key_iv = VALUES(key_iv),
         key_tag = VALUES(key_tag),
         key_hint = VALUES(key_hint),
         status = 'unchecked',
         last_error = NULL,
         last_checked_at = NULL`,
      [req.studioUser.userId, providerKey, label, encrypted.cipher, encrypted.iv, encrypted.tag, hint]
    );

    res.json({ success: true, providerKey, hint, status: 'unchecked' });
  } catch (err) {
    console.error('[Keys] 保存失败:', err.message);
    res.status(500).json({ error: { code: 'KEY_SAVE_FAILED', message: '密钥保存失败' } });
  }
});

// 用量汇总（今日 + 近 7 天 + 告警）
router.get('/usage/summary', requireStudioUser, async (req, res) => {
  try {
    const data = await keyUsage.summary(req.studioUser.userId);
    res.json(data);
  } catch (err) {
    console.error('[Keys] 用量汇总失败:', err.message);
    const notReady = err.code === 'ER_NO_SUCH_TABLE';
    res.status(notReady ? 503 : 500).json({
      error: {
        code: notReady ? 'USAGE_NOT_READY' : 'USAGE_SUMMARY_FAILED',
        message: notReady ? '用量表尚未迁移，请先执行 database/key_usage.sql' : '用量加载失败'
      }
    });
  }
});

// 保存告警阈值
router.put('/usage/limits', requireStudioUser, async (req, res) => {
  const keyId = Number(req.body?.keyId);
  if (!keyId) return fail(res, 400, 'KEY_REQUIRED', '缺少密钥 ID');
  try {
    await keyUsage.setLimits(req.studioUser.userId, keyId, req.body || {});
    res.json({ success: true });
  } catch (err) {
    if (err.code === 'KEY_NOT_FOUND') return fail(res, 404, 'KEY_NOT_FOUND', '密钥不存在或无权访问');
    console.error('[Keys] 保存阈值失败:', err.message);
    res.status(500).json({ error: { code: 'LIMIT_SAVE_FAILED', message: '阈值保存失败' } });
  }
});

// 确认/忽略告警
router.post('/usage/alerts/:id/ack', requireStudioUser, async (req, res) => {
  try {
    const ok = await keyUsage.acknowledgeAlert(req.studioUser.userId, Number(req.params.id));
    if (!ok) return fail(res, 404, 'ALERT_NOT_FOUND', '告警不存在');
    res.json({ success: true });
  } catch (err) {
    console.error('[Keys] 告警确认失败:', err.message);
    res.status(500).json({ error: { code: 'ALERT_ACK_FAILED', message: '操作失败' } });
  }
});

// 连通性自测
router.post('/:providerKey/test', requireStudioUser, async (req, res) => {
  const { providerKey } = req.params;
  try {
    const [rows] = await db.query(
      'SELECT * FROM kbit_user_api_keys WHERE user_id = ? AND provider_key = ? LIMIT 1',
      [req.studioUser.userId, providerKey]
    );
    if (rows.length === 0) return fail(res, 404, 'KEY_NOT_CONFIGURED', '尚未配置该厂商的密钥');

    const provider = await providerRegistry.getProvider(providerKey, req.studioUser.userId);
    if (!provider) return fail(res, 404, 'PROVIDER_NOT_FOUND', '厂商不存在');

    const apiKey = keyVault.decrypt({
      cipher: rows[0].key_cipher,
      iv: rows[0].key_iv,
      tag: rows[0].key_tag
    });

    try {
      const result = await adapters.testConnection(provider, apiKey);
      await db.query(
        "UPDATE kbit_user_api_keys SET status='active', last_checked_at=NOW(), last_error=NULL WHERE id=?",
        [rows[0].id]
      );
      res.json({ success: true, ...result });
    } catch (testErr) {
      const message = String(testErr.message || '连通性测试失败').slice(0, 500);
      await db.query(
        "UPDATE kbit_user_api_keys SET status='invalid', last_checked_at=NOW(), last_error=? WHERE id=?",
        [message, rows[0].id]
      );
      res.status(400).json({ error: { code: testErr.code || 'KEY_TEST_FAILED', message } });
    }
  } catch (err) {
    console.error('[Keys] 自测失败:', err.message);
    res.status(500).json({ error: { code: 'KEY_TEST_FAILED', message: '连通性测试失败' } });
  }
});

// 删除密钥
router.delete('/:providerKey', requireStudioUser, async (req, res) => {
  try {
    const [result] = await db.query(
      'DELETE FROM kbit_user_api_keys WHERE user_id = ? AND provider_key = ?',
      [req.studioUser.userId, req.params.providerKey]
    );
    if (result.affectedRows === 0) return fail(res, 404, 'KEY_NOT_FOUND', '密钥不存在');
    res.json({ success: true });
  } catch (err) {
    console.error('[Keys] 删除失败:', err.message);
    res.status(500).json({ error: { code: 'KEY_DELETE_FAILED', message: '删除失败' } });
  }
});

module.exports = router;
