/**
 * 视频模型付费门槛：
 * 非充值交费用户（含未登录、free、付费等级已过期）一律不得调用收费视频模型。
 * 魔法学校试用视频走 /api/agnes/videos，不经过本中间件。
 */
const jwt = require('jsonwebtoken');
const db = require('../db');
const { logger } = require('../services/loggerService');

const JWT_SECRET = process.env.JWT_SECRET || 'default-secret-key';
const PAID_TIERS = new Set(['basic', 'pro', 'plus', 'beta', 'dev']);

function parseSessionToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf-8');
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function reject(res, tier) {
  return res.status(403).json({
    error: '视频模型仅对付费用户开放',
    message: '视频模型仅对已充值用户开放，可先开启左侧「魔法学校」免费试用视频',
    code: 'VIDEO_PAID_ONLY',
    data: { tier }
  });
}

module.exports = async function videoPaidOnly(req, res, next) {
  const path = `${req.baseUrl || ''}${req.path || ''}`;
  const isVideoCreate = req.method === 'POST'
    && /\/videos(\/|$)/.test(path)
    && req.body && typeof req.body === 'object' && req.body.model;
  if (!isVideoCreate) return next();

  try {
    let userId = null;
    let email = null;

    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.slice(7), JWT_SECRET);
        userId = decoded.userId || decoded.id || null;
        email = decoded.email || null;
      } catch (_) {
        // 交给 session token 继续识别
      }
    }

    if (!userId && !email) {
      const session = parseSessionToken(req.headers['x-session-token'] || req.body?.sessionToken);
      if (session) {
        userId = session.user_id || session.userId || null;
        email = session.email || null;
      }
    }

    if (!userId && !email) return reject(res, 'anonymous');

    const numericId = Number(userId);
    const [rows] = await db.query(
      'SELECT user_tier, tier_expires_at FROM kbit_users WHERE id = ? OR email = ? LIMIT 1',
      [Number.isFinite(numericId) ? numericId : 0, email || '']
    );

    if (rows.length === 0) return reject(res, 'anonymous');

    let tier = String(rows[0].user_tier || 'free').toLowerCase();
    const expiresAt = rows[0].tier_expires_at ? new Date(rows[0].tier_expires_at) : null;
    if (tier !== 'free' && expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt < new Date()) {
      tier = 'free';
    }

    if (!PAID_TIERS.has(tier)) {
      logger.warn('[VideoGate] 非付费用户请求视频模型-已拦截', { userId, tier, path });
      return reject(res, tier);
    }

    next();
  } catch (error) {
    logger.error('[VideoGate] 付费校验失败', { message: error.message });
    res.status(503).json({
      error: '权限校验暂不可用',
      message: '权限校验暂时不可用，请稍后重试',
      code: 'VIDEO_GATE_UNAVAILABLE'
    });
  }
};
