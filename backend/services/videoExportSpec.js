/**
 * 导出规格与每日配额（P1 子模块）
 * 负责：规格白名单、会员分辨率上限、规格归一化、当日配额统计。
 * 独立成模块，避免 videoExportJobService 继续膨胀。
 */
const db = require('../db');

// 分辨率 × 画面比例的固定像素尺寸，规范化后可直接 concat
const SPEC_MATRIX = {
  '720p': { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] },
  '1080p': { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] }
};
const ASPECTS = ['16:9', '9:16', '1:1'];
const BITRATE_OPTIONS = [1500, 2500, 4000, 6000];
// 转场：none 直接拼接（默认，兼容现有成片），fade 淡入淡出，dissolve 叠化
const TRANSITIONS = ['none', 'fade', 'dissolve'];
const DEFAULT_SPEC = { resolution: '720p', aspect: '16:9', bitrate_kbps: 2500, fps: 30, transition: 'none' };
const RESOLUTION_RANK = { '720p': 0, '1080p': 1 };
// free / basic 最高 720P，pro / plus 及以上可导出 1080P
const TIER_MAX_RESOLUTION = { free: '720p', basic: '720p', pro: '1080p', plus: '1080p', admin: '1080p', dev: '1080p' };
// 每日导出配额（按任务创建次数计，失败/取消的任务不占额度）
const DAILY_QUOTA = { free: 3, basic: 10, pro: 20, plus: 20, admin: 100, dev: 100 };

/** 校验导出规格：非法值回落默认，超出会员上限直接拒绝 */
const normalizeSpec = (input, tier = 'free') => {
  const resolution = SPEC_MATRIX[input?.resolution] ? input.resolution : DEFAULT_SPEC.resolution;
  const aspect = ASPECTS.includes(input?.aspect) && SPEC_MATRIX[resolution][input.aspect]
    ? input.aspect
    : DEFAULT_SPEC.aspect;
  const bitrate = BITRATE_OPTIONS.includes(Number(input?.bitrate))
    ? Number(input.bitrate)
    : DEFAULT_SPEC.bitrate_kbps;
  const cap = TIER_MAX_RESOLUTION[tier] || '720p';
  if (RESOLUTION_RANK[resolution] > RESOLUTION_RANK[cap]) {
    const err = new Error(`当前会员最高支持 ${cap} 导出，升级后可导出 1080P / Your plan supports up to ${cap}`);
    err.status = 403;
    throw err;
  }
  const transition = TRANSITIONS.includes(input?.transition) ? input.transition : DEFAULT_SPEC.transition;
  return { resolution, aspect, bitrate_kbps: bitrate, fps: DEFAULT_SPEC.fps, transition };
};

/** 从数据库行还原规格，重试/恢复时沿用原参数 */
const specFromRow = (row) => {
  const resolution = SPEC_MATRIX[row?.resolution] ? row.resolution : DEFAULT_SPEC.resolution;
  const aspect = SPEC_MATRIX[resolution][row?.aspect] ? row.aspect : DEFAULT_SPEC.aspect;
  const bitrate = BITRATE_OPTIONS.includes(Number(row?.bitrate_kbps))
    ? Number(row.bitrate_kbps)
    : DEFAULT_SPEC.bitrate_kbps;
  const transition = TRANSITIONS.includes(row?.transition) ? row.transition : DEFAULT_SPEC.transition;
  return { resolution, aspect, bitrate_kbps: bitrate, fps: DEFAULT_SPEC.fps, transition };
};

const specDims = (spec) => {
  const [width, height] = SPEC_MATRIX[spec.resolution][spec.aspect];
  return { width, height };
};

const countToday = async (ownerKey) => {
  const [rows] = await db.query(
    "SELECT COUNT(*) AS total FROM `kbit_video_export_jobs` WHERE owner_key = ? AND created_at >= CURDATE() AND status NOT IN ('cancelled','failed')",
    [ownerKey]
  );
  return Number(rows?.[0]?.total) || 0;
};

/** 当日配额：free/basic/pro/plus 分别为 3/10/20/20 次 */
const getQuota = async (ownerKey, tier = 'free') => {
  const safeTier = DAILY_QUOTA[tier] ? tier : 'free';
  const limit = DAILY_QUOTA[safeTier];
  const used = await countToday(ownerKey);
  const reset = new Date();
  reset.setHours(24, 0, 0, 0);
  return { tier: safeTier, limit, used, remaining: Math.max(0, limit - used), resetAt: reset.toISOString() };
};

module.exports = {
  SPEC_MATRIX,
  DEFAULT_SPEC,
  normalizeSpec,
  specFromRow,
  specDims,
  getQuota
};
