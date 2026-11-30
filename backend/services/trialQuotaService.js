const db = require('../db');

const DAILY_IMAGE_LIMIT = Number(process.env.AGNES_TRIAL_DAILY_IMAGES || 10);
const DAILY_VIDEO_SECONDS = Number(process.env.AGNES_TRIAL_DAILY_VIDEO_SECONDS || 20);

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
    imageLimit: DAILY_IMAGE_LIMIT,
    imageUsed,
    imageRemaining: Math.max(0, DAILY_IMAGE_LIMIT - imageUsed),
    videoLimit: DAILY_VIDEO_SECONDS,
    videoUsed,
    videoRemaining: Math.max(0, DAILY_VIDEO_SECONDS - videoUsed)
  };
}

/**
 * 原子占用图片额度，并发提交也不会超发。
 */
async function consumeImages(userId, count) {
  await ensureRow(userId);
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

module.exports = {
  getQuota,
  consumeImages,
  releaseImages,
  QuotaExceededError,
  DAILY_IMAGE_LIMIT,
  DAILY_VIDEO_SECONDS
};
