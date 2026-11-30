/**
 * 会话签名令牌（HMAC-SHA256）
 * 格式：base64url(payload).base64url(signature)
 * 用于导出等敏感接口校验身份，防止伪造会员等级绕过水印。
 */
const crypto = require('crypto');

const SECRET = process.env.SESSION_SECRET || process.env.JWT_SECRET || 'kbitai-session-dev';

const signSession = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${signature}`;
};

const verifySession = (token) => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, signature] = parts;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    return data && (data.user_id || data.userId || data.email) ? data : null;
  } catch {
    return null;
  }
};

/** 兼容旧会话：Base64(JSON) 或直接 JSON */
const decodeLegacy = (token) => {
  if (!token || typeof token !== 'string') return null;
  try {
    const data = token.trim().startsWith('{')
      ? JSON.parse(token)
      : JSON.parse(Buffer.from(token, 'base64').toString('utf-8'));
    const userId = data.user_id || data.userId || data.email;
    return userId ? data : null;
  } catch {
    return null;
  }
};

/** 解码会话（签名优先，旧格式兜底），仅用于任务归属，不代表已授权 */
const decodeSession = (token) => verifySession(token) || decodeLegacy(token);

module.exports = { signSession, verifySession, decodeSession };
