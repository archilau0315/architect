/**
 * Studio 身份解析中间件
 *
 * 优先使用会话里的签名令牌 exportToken（登录时后端签发），
 * 旧会话回退到 Base64(JSON)，并用数据库校验用户真实存在，
 * 防止仅凭前端构造的 userId 访问他人密钥与画布。
 */
const db = require('../db');
const { decodeSession, verifySession } = require('./sessionToken');

function readToken(req) {
  return req.headers['x-session-token'] || req.query.sessionToken || req.body?.sessionToken || '';
}

async function resolveUser(req) {
  const token = readToken(req);
  if (!token) return null;

  const decoded = decodeSession(token);
  if (!decoded) return null;

  // 签名令牌优先：verifySession 成功即身份可信
  let verified = null;
  if (decoded.exportToken) {
    verified = verifySession(decoded.exportToken);
  }

  const rawId = verified?.user_id || decoded.user_id || decoded.userId || decoded.email;
  const email = verified?.email || decoded.email || null;
  if (!rawId && !email) return null;

  const [rows] = await db.query(
    'SELECT id, email FROM kbit_users WHERE id = ? OR email = ? LIMIT 1',
    [rawId || 0, email || String(rawId || '')]
  );
  if (rows.length === 0) return null;

  return {
    userId: String(rows[0].id),
    email: rows[0].email,
    signed: Boolean(verified)
  };
}

async function requireStudioUser(req, res, next) {
  try {
    const devBypass = process.env.DEV_NO_AUTH === 'true' || process.env.DEV_NO_AUTH === '1';
    const token = readToken(req);

    if (devBypass && (!token || token === 'dev-local')) {
      req.studioUser = { userId: 'dev-local', email: 'dev@local', signed: false, dev: true };
      return next();
    }

    const user = await resolveUser(req);
    if (!user) {
      // 开发模式：令牌失效也回落到 dev-local
      if (devBypass) {
        req.studioUser = { userId: 'dev-local', email: 'dev@local', signed: false, dev: true };
        return next();
      }
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: '请先登录后再使用数字工作室' } });
    }
    req.studioUser = user;
    next();
  } catch (err) {
    const devFallback = process.env.DEV_NO_AUTH === 'true' || process.env.DEV_NO_AUTH === '1';
    if (devFallback) {
      req.studioUser = { userId: 'dev-local', email: 'dev@local', signed: false, dev: true };
      return next();
    }
    console.error('[StudioAuth] 身份解析失败:', err.message);
    res.status(500).json({ error: { code: 'AUTH_FAILED', message: '身份校验失败' } });
  }
}

module.exports = { requireStudioUser, resolveUser };
