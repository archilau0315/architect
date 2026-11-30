/**
 * PH8 路由公共上下文 / PH8 route request context
 *
 * 从 routes/ph8.js 等价抽取：日志、脱敏、认证放行、请求类型/模型推断、用户解析、
 * HTML 实体解码、日志脱敏。
 * 行为与抽取前完全一致，仅移动位置。
 */

const db = require('../db');
const { logger, LogLevel } = require('./loggerService');

const isProduction = process.env.NODE_ENV === 'production';
const PH8_LOG_LEVEL = isProduction
  ? (LogLevel[process.env.PH8_LOG_LEVEL?.toUpperCase()] || LogLevel.WARN)
  : LogLevel.DEBUG;

/**
 * 统一日志函数 - 根据日志级别和环境配置决定是否输出
 */
const ph8Log = {
  debug: (message, data) => {
    if (PH8_LOG_LEVEL <= LogLevel.DEBUG) {
      logger.debug(`[PH8] ${message}`, data);
    }
  },
  info: (message, data) => {
    if (PH8_LOG_LEVEL <= LogLevel.INFO) {
      logger.info(`[PH8] ${message}`, data);
    }
  },
  warn: (message, data) => {
    if (PH8_LOG_LEVEL <= LogLevel.WARN) {
      logger.warn(`[PH8] ${message}`, data);
    }
  },
  error: (message, data) => {
    if (PH8_LOG_LEVEL <= LogLevel.ERROR) {
      logger.error(`[PH8] ${message}`, data);
    }
  }
};

/**
 * 脱敏用户标识 - 仅显示前后各2位
 */
const maskUserId = (userId) => {
  if (!userId || typeof userId !== 'string') return 'unknown';
  if (userId.length <= 4) return '***';
  return `${userId.substring(0, 2)}***${userId.substring(userId.length - 2)}`;
};

/**
 * 脱敏邮箱
 */
const maskEmail = (email) => {
  if (!email || typeof email !== 'string' || !email.includes('@')) return email;
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `***@${domain}`;
  return `${local.substring(0, 2)}***@${domain}`;
};

/**
 * [安全修复] 轻量级认证中间件（日志记录模式）
 * 对已登录用户透明放行，仅记录未认证请求用于安全审计
 * 不阻断业务请求，避免影响现有功能
 */
function requireAuth(req, res, next) {
  const sessionToken = req.headers['x-session-token'] || req.body?.sessionToken;
  const isInternalCall = req.headers['x-internal-service'] === 'true';
  const referer = req.headers['referer'] || '';
  const isFromOurSite = referer.includes('kbitai.com.cn');

  if (isInternalCall) {
    return next(); // 内部服务调用放行
  }

  // 来自我们站点的浏览器请求直接放行（用户已通过前端登录）
  if (isFromOurSite) {
    if (sessionToken) {
      try {
        let sessionData;
        if (typeof sessionToken === 'string' && sessionToken.startsWith('{')) {
          sessionData = JSON.parse(sessionToken);
        } else {
          const decoded = Buffer.from(sessionToken, 'base64').toString('utf-8');
          sessionData = JSON.parse(decoded);
        }
        req.authUser = { userId: sessionData.user_id || sessionData.email, email: sessionData.email || null };
      } catch (e) { /* token 格式不对也不阻断 */ }
    }
    return next(); // 同站请求始终放行
  }

  // 非同源且无 token 的请求：记录警告但仍然放行（不影响功能）
  if (!sessionToken) {
    ph8Log.warn('外部请求无token(已放行)', {
      path: req.path,
      ip: req.ip,
      referer: referer.substring(0, 80),
      ua: req.headers['user-agent']?.substring(0, 50)
    });
  }

  next(); // 默认放行所有请求，确保业务不受影响
}

/**
 * 判断请求类型
 * @param {string} path - 请求路径
 * @param {object} body - 请求体
 * @returns {string} - 请求类型
 */
function getRequestType(path, body) {
  if (path.includes('images')) return 'image';
  if (path.includes('videos')) return 'video';
  if (path.includes('chat')) return 'chat';
  if (path.includes('audio')) return 'audio';
  return 'unknown';
}

/**
 * 从请求体或路径中提取模型信息
 * @param {object} body - 请求体
 * @param {string} path - 请求路径（用于GET请求推断）
 * @returns {string} - 模型名称
 */
function getModel(body, path) {
  if (body && body.model) {
    return body.model;
  }
  if (path) {
    if (path.includes('/videos')) {
      const match = path.match(/\/videos\/([^\/\?]+)/);
      if (match && match[1]) {
        return `video-task:${match[1].substring(0, 12)}`;
      }
      return 'video-generation';
    }
    if (path.includes('/images')) return 'image-generation';
    if (path.includes('/chat')) return 'chat-completion';
  }
  return 'unknown';
}

/**
 * 获取用户ID（从请求头或请求体）
 * @param {object} req - Express 请求对象
 * @returns {Promise<{userId:*, rawValue:string}>} - 用户ID
 */
async function getUserId(req) {
  const allHeaders = Object.keys(req.headers).filter(k => k.toLowerCase().includes('user')).reduce((acc, k) => ({ ...acc, [k]: req.headers[k] }), {});
  ph8Log.debug('解析用户ID', {
    headers: Object.keys(allHeaders).join(', '),
    path: req.path
  });

  if (req.authUser && req.authUser.userId && req.authUser.userId !== 'guest' && req.authUser.userId !== '0') {
    const authUserId = req.authUser.userId;
    ph8Log.debug('从session token解析用户ID', { maskedUserId: maskUserId(authUserId) });
    if (typeof authUserId === 'string' && authUserId.includes('@')) {
      try {
        const [rows] = await db.query('SELECT id FROM kbit_users WHERE email = ? LIMIT 1', [authUserId]);
        if (rows.length > 0) {
          ph8Log.debug('邮箱转换为数字ID成功', { maskedEmail: maskEmail(authUserId), userId: rows[0].id });
          return { userId: rows[0].id, rawValue: authUserId };
        }
      } catch (e) { /* ignore */ }
    }
    if (typeof authUserId === 'string' && /^\d+$/.test(authUserId)) {
      return { userId: parseInt(authUserId), rawValue: authUserId };
    }
    return { userId: authUserId, rawValue: String(authUserId) };
  }

  let rawUserId = req.headers['x-user-id'] || req.headers['x-user-email'];
  ph8Log.debug('从请求头获取用户ID', { rawType: typeof rawUserId, hasValue: !!rawUserId });

  if (!rawUserId && req.body && req.body.user_id) {
    rawUserId = req.body.user_id;
    ph8Log.debug('从请求体获取用户ID', { maskedUserId: maskUserId(rawUserId) });
  }

  if (!rawUserId || rawUserId === 'guest' || rawUserId === '0' || rawUserId === '未识别') {
    ph8Log.warn('无法识别用户', {
      rawValue: rawUserId || '(empty)',
      referer: (req.headers['referer'] || '').substring(0, 50),
      ip: req.ip
    });
    return { userId: null, rawValue: rawUserId || '(empty)' };
  }

  if (typeof rawUserId === 'string' && rawUserId.includes('@')) {
    try {
      const [rows] = await db.query(
        'SELECT id FROM kbit_users WHERE email = ? LIMIT 1',
        [rawUserId]
      );
      if (rows.length > 0) {
        ph8Log.debug('邮箱转换为数字ID', { maskedEmail: maskEmail(rawUserId), userId: rows[0].id });
        return { userId: rows[0].id, rawValue: rawUserId };
      }
    } catch (err) {
      ph8Log.error('查询用户ID失败', { error: err.message });
    }
  }

  if (typeof rawUserId === 'string' && /^\d+$/.test(rawUserId)) {
    ph8Log.debug('解析数字ID', { userId: parseInt(rawUserId) });
    return { userId: parseInt(rawUserId), rawValue: rawUserId };
  }

  if (typeof rawUserId === 'number') {
    ph8Log.debug('解析数字类型ID', { userId: rawUserId });
    return { userId: rawUserId, rawValue: String(rawUserId) };
  }

  ph8Log.debug('返回原始值', { rawValue: rawUserId });
  return { userId: rawUserId, rawValue: String(rawUserId) };
}

// HTML 实体解码函数 - 修复图片数据中的 &#x2F; 等编码问题
function decodeHtmlEntities(str) {
  return str.replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
    return String.fromCharCode(parseInt(hex, 16));
  }).replace(/&#([0-9]+);/g, (match, dec) => {
    return String.fromCharCode(parseInt(dec, 10));
  });
}

/**
 * 清理日志对象 - 移除或截断大数据字段（如 base64 图片、长文本）
 * 防止日志文件膨胀和终端显示混乱
 */
function sanitizeForLog(obj, maxStrLen = 200) {
  if (!obj || typeof obj !== 'object') return obj;
  const result = Array.isArray(obj) ? [] : {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'b64_json' || key === 'data' && typeof value === 'string' && value.length > 100) {
      result[key] = `[base64 ${value.length} bytes]`;
    } else if (typeof value === 'string' && value.length > maxStrLen) {
      // 检测是否为 base64 数据（data URI 或纯 base64 长串）
      if (/^[A-Za-z0-9+/=]{200,}$/.test(value) || value.startsWith('data:')) {
        result[key] = `[truncated ${value.length} bytes]`;
      } else {
        result[key] = value.substring(0, maxStrLen) + `...[+${value.length - maxStrLen}]`;
      }
    } else if (typeof value === 'object' && value !== null) {
      result[key] = sanitizeForLog(value, maxStrLen);
    } else {
      result[key] = value;
    }
  }
  return result;
}

module.exports = {
  ph8Log,
  requireAuth,
  getRequestType,
  getModel,
  getUserId,
  decodeHtmlEntities,
  sanitizeForLog
};
