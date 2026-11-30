/**
 * 导出监控与告警（P1-5 子模块）
 * 负责：导出盘水位检查与告警、连续失败告警、近 N 天指标统计。
 * 通过 setRuntimeMetrics 获取队列/处理中数量，避免与任务服务循环依赖。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const db = require('../db');

const MIN_FREE_BYTES = 2 * 1024 * 1024 * 1024;
const DISK_WARN_BYTES = 5 * 1024 * 1024 * 1024;
// 独立导出目录：生产通过 EXPORT_DIR 指向独立目录/数据盘，未配置时退回系统临时目录
const EXPORT_ROOT = process.env.EXPORT_DIR || path.join(os.tmpdir(), 'kbitai-exports');

let runtimeMetrics = () => ({ queueLength: 0, activeCount: 0 });
/** 由任务服务注入实时队列指标 */
const setRuntimeMetrics = (fn) => {
  runtimeMetrics = fn;
};

/** 导出盘剩余空间，读不到时返回 null 不阻塞 */
const getFreeBytes = () => {
  try {
    const stat = fs.statfsSync(EXPORT_ROOT);
    return stat.bavail * stat.bsize;
  } catch {
    return null;
  }
};

const ensureDisk = () => {
  const free = getFreeBytes();
  if (free !== null && free < MIN_FREE_BYTES) {
    const gb = (free / 1024 / 1024 / 1024).toFixed(1);
    const err = new Error(`服务器存储空间不足（剩余 ${gb}GB），请稍后重试 / Insufficient storage`);
    err.status = 503;
    throw err;
  }
};

/** 导出盘健康状态：ok / warning(<5GB) / critical(<2GB) / unknown */
const diskStatus = () => {
  let freeBytes = null;
  let totalBytes = null;
  try {
    const stat = fs.statfsSync(EXPORT_ROOT);
    freeBytes = stat.bavail * stat.bsize;
    totalBytes = stat.blocks * stat.bsize;
  } catch {
    return { status: 'unknown', freeBytes, totalBytes, warnBytes: DISK_WARN_BYTES, blockBytes: MIN_FREE_BYTES };
  }
  const status = freeBytes < MIN_FREE_BYTES ? 'critical' : freeBytes < DISK_WARN_BYTES ? 'warning' : 'ok';
  return { status, freeBytes, totalBytes, warnBytes: DISK_WARN_BYTES, blockBytes: MIN_FREE_BYTES };
};

const lastDiskAlert = { level: '', at: 0 };

/** 磁盘告警：写日志并邮件通知（同一级别 6 小时内不重复发送） */
const sendDiskAlert = async (info) => {
  const to = process.env.ALERT_EMAIL || process.env.SMTP_FROM || '';
  if (!to) {
    console.warn('[videoExportMonitor] 磁盘告警未配置收件人（ALERT_EMAIL / SMTP_FROM）');
    return;
  }
  const gb = (n) => (n / 1024 / 1024 / 1024).toFixed(1);
  const level = info.status === 'critical' ? '空间不足' : '空间偏低';
  try {
    const mail = require('./mailService');
    await mail.sendEmail(
      to,
      `[KBITAI] 导出盘${level}`,
      `<p>导出目录：${EXPORT_ROOT}</p>`
        + `<p>剩余：${gb(info.freeBytes)}GB，总计：${gb(info.totalBytes)}GB</p>`
        + `<p>低于 2GB 时将拒绝新的导出任务，请及时清理 / 扩容。</p>`
    );
  } catch (err) {
    console.warn('[videoExportMonitor] 磁盘告警邮件发送失败:', err.message);
  }
};

const monitorDisk = async () => {
  const info = diskStatus();
  if (info.status === 'ok' || info.status === 'unknown' || info.freeBytes === null) return;
  const now = Date.now();
  if (lastDiskAlert.level === info.status && now - lastDiskAlert.at < 6 * 3600 * 1000) return;
  lastDiskAlert.level = info.status;
  lastDiskAlert.at = now;
  const gb = (info.freeBytes / 1024 / 1024 / 1024).toFixed(1);
  console.error(`[videoExportMonitor] 导出盘${info.status === 'critical' ? '空间不足' : '空间偏低'}：剩余 ${gb}GB（${EXPORT_ROOT}）`);
  await sendDiskAlert(info);
};

/** 启动磁盘巡检：5 秒后检查一次，之后每 30 分钟 */
const startDiskMonitor = () => {
  setTimeout(() => { void monitorDisk(); }, 5000);
  setInterval(() => { void monitorDisk(); }, 30 * 60 * 1000);
};

const lastFailureAlert = { at: 0 };

/** 源文件失效类错误（不计入系统成功率，也不触发运维告警） */
const SOURCE_ERROR_RE = /下载失败|Download failed|下载超时|Download timeout|重定向|Invalid redirect|视频地址不合法|Invalid video URL|超过大小限制|Clip too large|HTTP 4\d\d|HTTP 5\d\d/;
const classifyError = (message = '') => (SOURCE_ERROR_RE.test(String(message)) ? 'source' : 'system');

/** 连续失败告警：30 分钟内系统失败 ≥3 次时邮件通知（1 小时内不重复） */
const checkFailureBurst = async () => {
  if (Date.now() - lastFailureAlert.at < 3600 * 1000) return;
  try {
    const [rows] = await db.query(
      "SELECT error FROM `kbit_video_export_jobs` WHERE status = 'failed' AND (error_type IS NULL OR error_type <> 'source') AND updated_at >= DATE_SUB(NOW(), INTERVAL 30 MINUTE) ORDER BY updated_at DESC LIMIT 5"
    );
    if (rows.length < 3) return;
    lastFailureAlert.at = Date.now();
    const { queueLength, activeCount } = runtimeMetrics();
    console.error(`[videoExportMonitor] 连续失败告警：近 30 分钟失败 ${rows.length} 次，队列 ${queueLength}，处理中 ${activeCount}`);
    const to = process.env.ALERT_EMAIL || process.env.SMTP_FROM || '';
    if (!to) return;
    const reasons = rows.map((row) => `- ${String(row.error || '未知错误').slice(0, 160)}`).join('<br/>');
    const mail = require('./mailService');
    await mail.sendEmail(
      to,
      '[KBITAI] 导出任务连续失败',
      `<p>近 30 分钟导出失败 ${rows.length} 次（阈值 3 次）。</p>`
        + `<p>最近失败原因：</p><p>${reasons}</p>`
        + `<p>队列长度：${queueLength}，处理中：${activeCount}</p>`
    );
  } catch (err) {
    console.warn('[videoExportMonitor] 失败告警发送失败:', err.message);
  }
};

const lastRateAlert = { at: 0 };

/** 成功率下跌告警：近 20 个有效结果（排除源文件失效）成功率 <95% 时邮件（6 小时去重） */
const checkSuccessRateDrop = async () => {
  if (Date.now() - lastRateAlert.at < 6 * 3600 * 1000) return;
  try {
    const [rows] = await db.query(
      "SELECT status FROM `kbit_video_export_jobs` WHERE status IN ('done','failed') AND (error_type IS NULL OR error_type <> 'source') AND updated_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR) ORDER BY updated_at DESC LIMIT 20"
    );
    if (rows.length < 20) return;
    const done = rows.filter((row) => row.status === 'done').length;
    const rate = Number(((done / rows.length) * 100).toFixed(1));
    if (rate >= 95) return;
    lastRateAlert.at = Date.now();
    const { queueLength, activeCount } = runtimeMetrics();
    console.error(`[videoExportMonitor] 成功率下跌：近 ${rows.length} 个任务成功率 ${rate}%`);
    const to = process.env.ALERT_EMAIL || process.env.SMTP_FROM || '';
    if (!to) return;
    const mail = require('./mailService');
    await mail.sendEmail(
      to,
      '[KBITAI] 导出成功率下跌',
      `<p>近 ${rows.length} 个有效导出任务成功率 ${rate}%（目标 ≥95%，不含源文件失效）。</p>`
        + `<p>队列长度：${queueLength}，处理中：${activeCount}</p>`
    );
  } catch (err) {
    console.warn('[videoExportMonitor] 成功率告警发送失败:', err.message);
  }
};

/** 任务结束后统一上报：写入现有监控表，并按需触发告警 */
const recordOutcome = async ({ jobId, status, durationMs = 0, error = '', resolution = '' }) => {
  const errorType = status === 'failed' ? classifyError(error) : null;
  try {
    const monitoring = require('./monitoringService');
    await monitoring.recordExportJob({ durationMs, success: status === 'done', errorType, resolution, error });
  } catch (err) {
    console.warn('[videoExportMonitor] 导出监控上报失败:', err.message);
  }
  if (status === 'failed' && errorType !== 'source') await checkFailureBurst();
  if (status === 'done' || (status === 'failed' && errorType !== 'source')) await checkSuccessRateDrop();
};

/** 近 N 天导出指标：成功率、平均/P95 耗时、失败原因 Top、队列与磁盘水位 */
const getStats = async (days = 7) => {
  const safeDays = Math.min(Math.max(Number(days) || 7, 1), 30);
  const [rows] = await db.query(
    'SELECT status, duration_ms, error, error_type, file_size FROM `kbit_video_export_jobs` WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)',
    [safeDays]
  );
  const done = rows.filter((row) => row.status === 'done');
  const failed = rows.filter((row) => row.status === 'failed');
  const cancelled = rows.filter((row) => row.status === 'cancelled');
  const sourceFailed = failed.filter((row) => row.error_type === 'source').length;
  const systemFailed = failed.length - sourceFailed;
  const durations = done
    .map((row) => Number(row.duration_ms) || 0)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const avg = durations.length
    ? Math.round(durations.reduce((sum, n) => sum + n, 0) / durations.length)
    : 0;
  const p95 = durations.length
    ? durations[Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)]
    : 0;

  const counts = new Map();
  failed.forEach((row) => {
    const key = String(row.error || '未知错误')
      .replace(/^第 \d+\/\d+ 段[:：]\s*/, '')
      .slice(0, 80);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  const topErrors = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));

  const { queueLength, activeCount } = runtimeMetrics();
  const settled = done.length + failed.length;
  const validSettled = done.length + systemFailed;
  return {
    windowDays: safeDays,
    total: rows.length,
    done: done.length,
    failed: failed.length,
    cancelled: cancelled.length,
    sourceFailed,
    systemFailed,
    successRate: settled > 0 ? Number(((done.length / settled) * 100).toFixed(1)) : null,
    // 目标口径：排除源文件失效后的成功率
    successRateExcludingSource: validSettled > 0 ? Number(((done.length / validSettled) * 100).toFixed(1)) : null,
    avgDurationMs: avg,
    p95DurationMs: p95,
    avgFileSize: done.length
      ? Math.round(done.reduce((sum, row) => sum + (Number(row.file_size) || 0), 0) / done.length)
      : 0,
    topErrors,
    queueLength,
    activeCount,
    disk: diskStatus()
  };
};

module.exports = {
  EXPORT_ROOT,
  getFreeBytes,
  ensureDisk,
  diskStatus,
  startDiskMonitor,
  classifyError,
  recordOutcome,
  checkFailureBurst,
  getStats,
  setRuntimeMetrics
};
