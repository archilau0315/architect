const db = require('../db');

// 0 表示不限额度（魔法学校免费通道默认不限）；正数表示每日上限
const DAILY_IMAGE_LIMIT = Number(process.env.AGNES_TRIAL_DAILY_IMAGES ?? 0);
const DAILY_VIDEO_SECONDS = Number(process.env.AGNES_TRIAL_DAILY_VIDEO_SECONDS ?? 0);
const UNLIMITED_IMAGES = !Number.isFinite(DAILY_IMAGE_LIMIT) || DAILY_IMAGE_LIMIT <= 0;
const UNLIMITED_VIDEO = !Number.isFinite(DAILY_VIDEO_SECONDS) || DAILY_VIDEO_SECONDS <= 0;

class QuotaExceededError extends Error {
  constructor(message, quota) {
    super(message);
    this.name = 'QuotaExceededError';
    this.status = 429;
    this.code = 'TRIAL_QUOTA_EXCEEDED';
    this.quota = quota;
  }
}

async function ensureRow(userId) {
  await db.query(
    `INSERT IGNORE INTO kbit_trial_quotas (user_id, quota_date, image_count, video_seconds)
     VALUES (?, CURDATE(), 0, 0)`,
    [String(userId)]
  );
}

async function getQuota(userId) {
  await ensureRow(userId);
  const [rows] = await db.query(
    `SELECT image_count, video_seconds
     FROM kbit_trial_quotas
     WHERE user_id = ? AND quota_date = CURDATE()
     LIMIT 1`,
    [String(userId)]
  );

  const imageUsed = rows[0]?.image_count || 0;
  const videoUsed = rows[0]?.video_seconds || 0;

  return {
    imageUnlimited: UNLIMITED_IMAGES,
    imageLimit: UNLIMITED_IMAGES ? null : DAILY_IMAGE_LIMIT,
    imageUsed,
    imageRemaining: UNLIMITED_IMAGES ? null : Math.max(0, DAILY_IMAGE_LIMIT - imageUsed),
    videoUnlimited: UNLIMITED_VIDEO,
    videoLimit: UNLIMITED_VIDEO ? null : DAILY_VIDEO_SECONDS,
    videoUsed,
    videoRemaining: UNLIMITED_VIDEO ? null : Math.max(0, DAILY_VIDEO_SECONDS - videoUsed)
  };
}

/**
 * 原子占用图片额度，并发提交也不会超发。
 */
async function consumeImages(userId, count) {
  await ensureRow(userId);

  // 不限额度：只累加用量用于统计，不做上限校验
  if (UNLIMITED_IMAGES) {
    await db.query(
      `UPDATE kbit_trial_quotas
       SET image_count = image_count + ?
       WHERE user_id = ? AND quota_date = CURDATE()`,
      [count, String(userId)]
    );
    return getQuota(userId);
  }

  const [result] = await db.query(
    `UPDATE kbit_trial_quotas
     SET image_count = image_count + ?
     WHERE user_id = ? AND quota_date = CURDATE() AND image_count + ? <= ?`,
    [count, String(userId), count, DAILY_IMAGE_LIMIT]
  );

  if (!result.affectedRows) {
    const quota = await getQuota(userId);
    throw new QuotaExceededError('今日试用图片额度已用完', quota);
  }

  return getQuota(userId);
}

/**
 * 上游失败时退回已占用额度。
 */
async function releaseImages(userId, count) {
  await db.query(
    `UPDATE kbit_trial_quotas
     SET image_count = GREATEST(0, image_count - ?)
     WHERE user_id = ? AND quota_date = CURDATE()`,
    [count, String(userId)]
  );
}

/**
 * 原子占用视频额度（按秒），并发提交也不会超发。
 */
async function consumeVideoSeconds(userId, seconds) {
  await ensureRow(userId);

  if (UNLIMITED_VIDEO) {
    await db.query(
      `UPDATE kbit_trial_quotas
       SET video_seconds = video_seconds + ?
       WHERE user_id = ? AND quota_date = CURDATE()`,
      [seconds, String(userId)]
    );
    return getQuota(userId);
  }

  const [result] = await db.query(
    `UPDATE kbit_trial_quotas
     SET video_seconds = video_seconds + ?
     WHERE user_id = ? AND quota_date = CURDATE() AND video_seconds + ? <= ?`,
    [seconds, String(userId), seconds, DAILY_VIDEO_SECONDS]
  );

  if (!result.affectedRows) {
    const quota = await getQuota(userId);
    throw new QuotaExceededError('今日试用视频额度已用完', quota);
  }

  return getQuota(userId);
}

/**
 * 上游创建失败时退回已占用视频额度。
 */
async function releaseVideoSeconds(userId, seconds) {
  await db.query(
    `UPDATE kbit_trial_quotas
     SET video_seconds = GREATEST(0, video_seconds - ?)
     WHERE user_id = ? AND quota_date = CURDATE()`,
    [seconds, String(userId)]
  );
}

module.exports = {
  getQuota,
  consumeImages,
  releaseImages,
  consumeVideoSeconds,
  releaseVideoSeconds,
  QuotaExceededError,
  DAILY_IMAGE_LIMIT,
  DAILY_VIDEO_SECONDS
};
