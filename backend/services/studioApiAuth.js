/**
 * Studio 外部 API Token：生成、列表、撤销、鉴权（X-Studio-Api-Key 或 Bearer）
 */
const crypto = require('crypto');
const db = require('../db');

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

async function createToken(userId, name = '外部 Skill/Agent') {
  const token = `sk_studio_${crypto.randomBytes(24).toString('hex')}`;
  const hash = sha256(token);
  const prefix = token.slice(0, 16);
  const [result] = await db.query(
    'INSERT INTO kbit_studio_api_tokens (user_id, name, token_hash, token_prefix) VALUES (?, ?, ?, ?)',
    [userId, String(name || '外部 Skill/Agent').slice(0, 120), hash, prefix]
  );
  return { id: result.insertId, name, token, prefix };
}

async function listTokens(userId) {
  const [rows] = await db.query(
    'SELECT id, name, token_prefix, last_used_at, created_at, revoked_at FROM kbit_studio_api_tokens WHERE user_id = ? ORDER BY id DESC LIMIT 50',
    [userId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    prefix: row.token_prefix,
    lastUsedAt: row.last_used_at,
    createdAt: row.created_at,
    revokedAt: row.revoked_at
  }));
}

async function revokeToken(userId, id) {
  const [result] = await db.query(
    'UPDATE kbit_studio_api_tokens SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    [id, userId]
  );
  return result.affectedRows > 0;
}

async function requireStudioApiKey(req, res, next) {
  const header = req.headers['x-studio-api-key'];
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const raw = String(header || bearer || '').trim();
  if (!raw) {
    return res.status(401).json({ error: { code: 'STUDIO_API_KEY_REQUIRED', message: '缺少 X-Studio-Api-Key' } });
  }
  try {
    const [rows] = await db.query(
      'SELECT id, user_id FROM kbit_studio_api_tokens WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1',
      [sha256(raw)]
    );
    if (!rows[0]) {
      return res.status(401).json({ error: { code: 'STUDIO_API_KEY_INVALID', message: '外部 API Key 无效或已撤销' } });
    }
    db.query('UPDATE kbit_studio_api_tokens SET last_used_at = NOW() WHERE id = ?', [rows[0].id]).catch(() => {});
    req.studioUser = { userId: rows[0].user_id };
    req.studioApiTokenId = rows[0].id;
    next();
  } catch (err) {
    res.status(500).json({ error: { code: 'STUDIO_API_AUTH_FAILED', message: err.message || '鉴权失败' } });
  }
}

module.exports = { createToken, listTokens, revokeToken, requireStudioApiKey };
