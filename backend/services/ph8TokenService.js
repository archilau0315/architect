const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { logger, LogLevel } = require('./loggerService');

const isProduction = process.env.NODE_ENV === 'production';
const TOKEN_LOG_LEVEL = isProduction
  ? (LogLevel[process.env.TOKEN_LOG_LEVEL?.toUpperCase()] || LogLevel.WARN)
  : LogLevel.INFO;

const tokenLog = {
  debug: (message, data) => {
    if (TOKEN_LOG_LEVEL <= LogLevel.DEBUG) {
      logger.debug(`[Token] ${message}`, data);
    }
  },
  info: (message, data) => {
    if (TOKEN_LOG_LEVEL <= LogLevel.INFO) {
      logger.info(`[Token] ${message}`, data);
    }
  },
  warn: (message, data) => {
    if (TOKEN_LOG_LEVEL <= LogLevel.WARN) {
      logger.warn(`[Token] ${message}`, data);
    }
  },
  error: (message, data) => {
    if (TOKEN_LOG_LEVEL <= LogLevel.ERROR) {
      logger.error(`[Token] ${message}`, data);
    }
  }
};

async function recordUsage(data) {
  try {
    const featureMap = {
      'image': 'image_gen', 'video': 'video_gen', 'chat': 'chat',
      'audio': 'chat', 'enhance': 'prompt_enhance', 'analyze': 'image_analyze'
    };
    const rawFeature = data.requestType || '';
    const feature = featureMap[rawFeature] || rawFeature || 'chat';
    const dbModel = data.model || data.modelId || 'unknown';

    let dbUserId = 0;
    if (data.userId && data.userId !== 'guest' && data.userId !== '0' && data.userId !== '未识别') {
      if (typeof data.userId === 'number') dbUserId = data.userId;
      else if (/^\d+$/.test(data.userId)) dbUserId = parseInt(data.userId);
      else dbUserId = data.userId;
    }

    let actualCost = parseFloat(data.cost) || 0;
    const points = Math.round(actualCost * 1000);

    // 自动查询用户昵称和邮箱（当调用方未提供或为空时）
    let userNickname = data.userNickname || null;
    let userEmail = data.userEmail || null;
    if ((!userNickname || !userEmail) && dbUserId && dbUserId > 0) {
      try {
        const [userRows] = await db.query(
          'SELECT nickname, email FROM kbit_users WHERE id = ? LIMIT 1',
          [dbUserId]
        );
        if (userRows.length > 0) {
          if (!userNickname) userNickname = userRows[0].nickname || null;
          if (!userEmail) userEmail = userRows[0].email || null;
        }
      } catch (queryErr) {
        tokenLog.warn('查询用户昵称邮箱失败，使用默认值', { error: queryErr.message, userId: dbUserId });
        if (!userNickname) userNickname = '未知用户';
        if (!userEmail) userEmail = String(dbUserId);
      }
    } else if (!userNickname) {
      userNickname = '未知用户';
    }
    if (!userEmail) userEmail = String(dbUserId || 'unknown');

    await db.query(
      'INSERT INTO kbit_usage_logs (user_id, user_nickname, user_email, request_id, feature, model_id, channel_id, prompt_tokens, completion_tokens, total_tokens, points_cost, actual_cost, status, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())',
      [dbUserId, userNickname, userEmail, data.requestId || uuidv4(), feature, dbModel, data.channelId || 'default',
       data.promptTokens || 0, data.completionTokens || 0, data.totalTokens, points,
       actualCost, data.status || 'success', data.ipAddress || '']
    );
    tokenLog.debug('使用记录成功', { userId: data.userId, points, nickname: userNickname });
    return true;
  } catch (err) {
    tokenLog.error('使用记录失败', { error: err.message, userId: data.userId });
    return false;
  }
}

/**
 * 在指定执行器（连接池或事务连接）上扣减余额
 * @returns {Promise<{ok: boolean, points?: number, reason?: string}>}
 */
async function deductBalanceOn(executor, userId, cost) {
  const points = Math.round(cost * 1000);
  if (!Number.isFinite(points) || points <= 0) return { ok: true, points: 0 };

  const userIdStr = String(userId);
  const isNumericId = !isNaN(userIdStr) && userIdStr.trim() !== '';
  const queryValue = isNumericId ? parseInt(userIdStr) : userIdStr;
  const whereCondition = isNumericId ? 'id = ?' : 'email = ?';

  const [userRows] = await executor.query(
    `SELECT total_earned, total_points, daily_quota, daily_used, daily_reset_at
     FROM kbit_users WHERE ${whereCondition}`, [queryValue]
  );

  if (userRows.length === 0) {
    tokenLog.error('扣减余额失败-用户不存在', { userId });
    return { ok: false, reason: 'USER_NOT_FOUND' };
  }

  const user = userRows[0];
  let { total_points, daily_quota, daily_used, daily_reset_at } = user;

  const today = new Date().toISOString().split('T')[0];
  if (daily_reset_at !== today || daily_reset_at === null) {
    daily_used = 0;
    await executor.query(`UPDATE kbit_users SET daily_used = 0, daily_reset_at = ? WHERE ${whereCondition}`, [today, queryValue]);
  }

  const dailyRemaining = Math.max(0, daily_quota - daily_used);
  const totalAvailable = (total_points || 0) + dailyRemaining;

  if (totalAvailable < points) {
    tokenLog.warn('余额不足-拒绝扣减', {
      userId,
      cost,
      points,
      dailyRemaining,
      totalPoints: total_points || 0,
      totalAvailable
    });
    return { ok: false, reason: 'INSUFFICIENT_BALANCE' };
  }

  const deductFromDaily = Math.min(points, dailyRemaining);
  const deductFromTotal = Math.max(0, points - deductFromDaily);
  const newDailyUsed = daily_used + deductFromDaily;

  await executor.query(
    `UPDATE kbit_users
     SET total_points = GREATEST(0, total_points - ?),
         daily_used = ?,
         updated_at = NOW()
     WHERE ${whereCondition}`,
    [deductFromTotal, newDailyUsed, queryValue]
  );

  tokenLog.info('余额扣减成功', {
    userId,
    cost,
    points,
    deductFromDaily,
    deductFromTotal,
    remainingBalance: (total_points || 0) - deductFromTotal
  });
  return { ok: true, points };
}

async function deductBalance(userId, cost, nickname, email) {
  try {
    const result = await deductBalanceOn(db, userId, cost);
    return result.ok;
  } catch (err) {
    tokenLog.error('余额扣减失败', { error: err.message, userId });
    return false;
  }
}

/**
 * 在指定执行器上退回积分：先冲回当日额度，剩余部分回补总积分
 */
async function refundBalanceOn(executor, userId, cost) {
  const points = Math.round(cost * 1000);
  if (!Number.isFinite(points) || points <= 0) return { ok: true, points: 0 };

  const userIdStr = String(userId);
  const isNumericId = !isNaN(userIdStr) && userIdStr.trim() !== '';
  const queryValue = isNumericId ? parseInt(userIdStr) : userIdStr;
  const whereCondition = isNumericId ? 'id = ?' : 'email = ?';

  const [rows] = await executor.query(
    `SELECT daily_used FROM kbit_users WHERE ${whereCondition}`, [queryValue]
  );
  if (rows.length === 0) return { ok: false, reason: 'USER_NOT_FOUND' };

  const dailyUsed = Number(rows[0].daily_used) || 0;
  const refundDaily = Math.min(points, dailyUsed);
  const refundTotal = points - refundDaily;

  await executor.query(
    `UPDATE kbit_users
     SET daily_used = GREATEST(0, daily_used - ?),
         total_points = total_points + ?,
         updated_at = NOW()
     WHERE ${whereCondition}`,
    [refundDaily, refundTotal, queryValue]
  );

  tokenLog.info('余额退回成功', { userId, cost, points, refundDaily, refundTotal });
  return { ok: true, points };
}

/**
 * 视频按任务幂等结算（P0 4.4）
 * 日志中的 actual_cost 表示“已扣金额”，只对差额补扣或退款；settled_at 非空即视为已结算。
 * @param {{logId: number, userId: number|string, actualCost: number}} params
 * @returns {Promise<{status: string, delta?: number, settlementStatus?: string, reason?: string}>}
 */
async function settleVideoUsage({ logId, userId, actualCost }) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT id, user_id, actual_cost, settled_at FROM kbit_usage_logs WHERE id = ? FOR UPDATE',
      [logId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return { status: 'not_found' };
    }

    const row = rows[0];
    if (row.settled_at) {
      await conn.rollback();
      tokenLog.info('视频结算已存在，跳过重复结算', { logId });
      return { status: 'already_settled' };
    }

    const charged = Number(row.actual_cost) || 0;
    const actual = Number(actualCost) || 0;
    const delta = Math.round((actual - charged) * 1000000) / 1000000;
    let settlementStatus = 'settled_no_change';

    if (delta > 0) {
      const deducted = await deductBalanceOn(conn, userId || row.user_id, delta);
      if (!deducted.ok) {
        await conn.rollback();
        tokenLog.error('视频差额补扣失败，等待对账', { logId, delta, reason: deducted.reason });
        return { status: 'failed', reason: deducted.reason };
      }
      settlementStatus = 'settled_topup';
    } else if (delta < 0) {
      const refunded = await refundBalanceOn(conn, userId || row.user_id, -delta);
      if (!refunded.ok) {
        await conn.rollback();
        tokenLog.error('视频差额退款失败，等待对账', { logId, delta, reason: refunded.reason });
        return { status: 'failed', reason: refunded.reason };
      }
      settlementStatus = 'settled_refund';
    }

    await conn.query(
      `UPDATE kbit_usage_logs
       SET actual_cost = ?, points_cost = ?, settled_at = NOW(), settlement_status = ?
       WHERE id = ?`,
      [actual, Math.round(actual * 1000), settlementStatus, logId]
    );
    await conn.commit();
    tokenLog.info('视频结算完成', { logId, charged, actual, delta, settlementStatus });
    return { status: 'settled', delta, settlementStatus };
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    tokenLog.error('视频结算异常', { logId, error: err.message });
    return { status: 'failed', reason: err.message };
  } finally {
    conn.release();
  }
}

/**
 * 视频创建阶段已发生的扣费，回写到使用日志的“已扣金额”字段
 */
async function markVideoCharged(requestId, cost) {
  try {
    await db.query(
      'UPDATE kbit_usage_logs SET actual_cost = ?, points_cost = ? WHERE request_id = ?',
      [Number(cost) || 0, Math.round((Number(cost) || 0) * 1000), requestId]
    );
    return true;
  } catch (err) {
    tokenLog.error('回写视频已扣金额失败', { requestId, error: err.message });
    return false;
  }
}

async function rechargeBalance(userId, amount) {
  try {
    const userIdStr = String(userId);

    let q = `UPDATE kbit_users SET total_earned = total_earned + ?, total_points = total_points + ?, updated_at = NOW() WHERE email = ?`;
    let p = [amount, amount, userIdStr];

    if (!isNaN(userIdStr) && userIdStr.trim() !== '') {
      q = `UPDATE kbit_users SET total_earned = total_earned + ?, total_points = total_points + ?, updated_at = NOW() WHERE email = ? OR id = ?`;
      p = [amount, amount, userIdStr, parseInt(userIdStr)];
    }

    await db.query(q, p);
    tokenLog.info('余额充值成功', { userId, amount });
    return true;
  } catch (err) {
    tokenLog.error('余额充值失败', { error: err.message, userId });
    return false;
  }
}

async function getUserBalance(userId) {
  try {
    const userIdStr = String(userId);
    let q = 'SELECT nickname, email, total_earned, total_points, daily_quota, daily_used, daily_reset_at FROM kbit_users WHERE email = ?';
    let p = [userIdStr];
    if (!isNaN(userIdStr) && userIdStr.trim() !== '') {
      q = 'SELECT nickname, email, total_earned, total_points, daily_quota, daily_used, daily_reset_at FROM kbit_users WHERE email = ? OR id = ?';
      p = [userIdStr, parseInt(userIdStr)];
    }

    let userRows = [];
    try { [userRows] = await db.query(q, p); } catch (e) { tokenLog.error('查询用户失败', { error: e.message }); }

    const totalEarned = userRows.length > 0 ? (userRows[0].total_earned || 0) : 0;
    const totalPoints = userRows.length > 0 ? (userRows[0].total_points || 0) : 0;
    const dailyQuota = userRows.length > 0 ? (userRows[0].daily_quota || 200) : 200;
    const dailyUsed = userRows.length > 0 ? (userRows[0].daily_used || 0) : 0;
    const dailyRemaining = Math.max(0, dailyQuota - dailyUsed);
    const consumedTotal = totalEarned - totalPoints;

    let todayStats = { totalTokens: 0, requestCount: 0 };
    try {
      [todayStats] = await db.query(
        `SELECT COALESCE(SUM(points_cost),0) as totalTokens, COUNT(*) as requestCount
         FROM kbit_usage_logs WHERE user_id=? AND DATE(created_at)=CURDATE()`, [userId]);
    } catch (_) {}

    let monthStats = { totalTokens: 0 };
    try {
      [monthStats] = await db.query(
        `SELECT COALESCE(SUM(points_cost),0) as totalTokens FROM kbit_usage_logs
         WHERE user_id=? AND YEAR(created_at)=YEAR(CURDATE()) AND MONTH(created_at)=MONTH(CURDATE())`, [userId]);
    } catch (_) {}

    let totalStats = { totalTokens: 0 };
    try {
      [totalStats] = await db.query(
        `SELECT COALESCE(SUM(points_cost),0) as totalTokens FROM kbit_usage_logs WHERE user_id=?`, [userId]);
    } catch (_) {}

    return {
      userId,
      userNickname: userRows.length > 0 ? userRows[0].nickname : null,
      userEmail: userRows.length > 0 ? userRows[0].email : userId,

      totalPoints: totalEarned,
      balance: totalPoints,
      consumedTotal: consumedTotal,

      dailyQuota: dailyQuota,
      dailyRemaining: dailyRemaining,
      dailyUsed: dailyUsed,

      usedToday: Math.ceil(todayStats.totalTokens || 0),
      usedThisMonth: Math.ceil(monthStats.totalTokens || 0),
      usedAllTime: Math.ceil(totalStats.totalTokens || 0),

      todayRequestCount: todayStats.requestCount || 0
    };
  } catch (err) {
    tokenLog.error('获取余额失败', { error: err.message, userId });
    return { userId, totalPoints: 0, balance: 0, consumedTotal: 0, dailyQuota:200, dailyRemaining:200, dailyUsed:0, usedToday:0, usedThisMonth:0, usedAllTime:0 };
  }
}

async function getUserUsageStats(userId, startDate, endDate) {
  try {
    const [rows] = await db.query(
      `SELECT COUNT(*) as requestCount, SUM(total_tokens) as totalTokens,
              SUM(prompt_tokens) as promptTokens, SUM(completion_tokens) as completionTokens
       FROM kbit_usage_logs WHERE user_id=? AND created_at BETWEEN ? AND ?`,
      [userId, startDate, endDate]);
    return rows[0];
  } catch (err) { tokenLog.error('获取使用统计失败', { error: err.message }); return null; }
}

async function getUserUsageHistory(userId, limit = 50, offset = 0) {
  try {
    const [rows] = await db.query(
      `SELECT * FROM kbit_usage_logs WHERE user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [userId, limit, offset]);
    return rows;
  } catch (err) { tokenLog.error('获取使用历史失败', { error: err.message }); return []; }
}

async function checkTierExpiry() {
  try {
    const [expiredUsers] = await db.query(
      `SELECT id,email,nickname,user_tier,tier_expires_at FROM kbit_users
       WHERE tier_expires_at IS NOT NULL AND tier_expires_at < NOW() AND user_tier!='free' AND status=1`);
    if (!expiredUsers.length) return { downgraded:0, skipped:0 };

    let n = 0;
    for (const u of expiredUsers) {
      await db.query(`UPDATE kbit_users SET user_tier='free',tier_expires_at=NULL,daily_quota=200,updated_at=NOW() WHERE id=?`, [u.id]);
      n++;
    }
    tokenLog.info('等级过期检查完成', { downgraded: n, skipped: expiredUsers.length - n });
    return { downgraded:n, skipped: expiredUsers.length-n };
  } catch (err) { tokenLog.error('等级过期检查失败', { error: err.message }); return { downgraded:0, skipped:0 }; }
}

async function checkUserTierExpiry(userId) {
  try {
    const [users] = await db.query(`SELECT id,user_tier,tier_expires_at FROM kbit_users WHERE id=?`, [userId]);
    if (!users.length) return null;
    const u = users[0];
    if (u.user_tier==='free' || !u.tier_expires_at) return { expired:false, previousTier:u.user_tier, currentTier:u.user_tier };
    if (new Date(u.tier_expires_at) <= new Date()) {
      await db.query(`UPDATE kbit_users SET user_tier='free',tier_expires_at=NULL,daily_quota=200,updated_at=NOW() WHERE id=?`, [userId]);
      tokenLog.info('用户等级已过期', { userId, previousTier: u.user_tier, currentTier: 'free' });
      return { expired:true, previousTier:u.user_tier, currentTier:'free' };
    }
    return { expired:false, previousTier:u.user_tier, currentTier:u.user_tier };
  } catch (err) { tokenLog.error('检查用户等级过期失败', { error: err.message }); return null; }
}

async function resetDailyUsage() {
  try {
    await checkTierExpiry();
    await db.query(`UPDATE kbit_users SET daily_used=0, daily_reset_at=CURDATE(), updated_at=NOW()`);
    tokenLog.info('每日使用量已重置');
    return true;
  } catch (err) { tokenLog.error('重置每日使用量失败', { error: err.message }); return false; }
}

async function resetMonthlyUsage() { return true; }

async function logApiCall(data) {
  try {
    await db.query(
      `INSERT INTO ph8_api_logs (log_id,user_id,user_nickname,user_email,endpoint,request_body,response_body,status_code) VALUES (?,?,?,?,?,?,?,?)`,
      [uuidv4(), data.userId, data.userNickname||null, data.userEmail||null, data.endpoint, data.requestBody||null, data.responseBody||null, data.statusCode||null]);
    return true;
  } catch (err) { tokenLog.error('记录API日志失败', { error: err.message }); return false; }
}

module.exports = {
  recordUsage, deductBalance, rechargeBalance, getUserBalance,
  settleVideoUsage, markVideoCharged, refundBalanceOn,
  getUserUsageStats, getUserUsageHistory, checkTierExpiry, checkUserTierExpiry,
  resetDailyUsage, resetMonthlyUsage, logApiCall
};
