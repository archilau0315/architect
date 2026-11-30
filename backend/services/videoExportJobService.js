/**
 * 异步视频拼接任务（P0：持久化恢复 + 断点续传 + 真实进度 + 取消/重试）
 * 流程：按画布顺序下载各段 -> 统一 1280x720/30fps/立体声 -> concat -> 可选水印
 * 任务与源地址落库，服务重启后自动恢复；FFmpeg 进度实时写库；输出保留 24 小时。
 */
const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const db = require('../db');
const { verifySession, decodeSession } = require('./sessionToken');

const MIN_SEGMENTS = 2;
const MAX_SEGMENTS = 20;
const MAX_SEGMENT_BYTES = 300 * 1024 * 1024;
const MAX_TOTAL_BYTES = 800 * 1024 * 1024;
const MAX_ACTIVE = 2;
const MAX_RETRY = 2;
const MIN_FREE_BYTES = 2 * 1024 * 1024 * 1024;
const DISK_WARN_BYTES = 5 * 1024 * 1024 * 1024;
// 独立导出目录：生产通过 EXPORT_DIR 指向独立目录/数据盘，未配置时退回系统临时目录
const EXPORT_ROOT = process.env.EXPORT_DIR || path.join(os.tmpdir(), 'kbitai-exports');
// 与无水印下载权限保持一致：pro / plus / admin / dev
const NO_WATERMARK_TIERS = ['pro', 'plus', 'admin', 'dev'];
// 导出规格：分辨率 × 画面比例的固定像素尺寸，规范化后可直接 concat
const SPEC_MATRIX = {
  '720p': { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] },
  '1080p': { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] }
};
const ASPECTS = ['16:9', '9:16', '1:1'];
const BITRATE_OPTIONS = [1500, 2500, 4000, 6000];
const DEFAULT_SPEC = { resolution: '720p', aspect: '16:9', bitrate_kbps: 2500, fps: 30 };
const RESOLUTION_RANK = { '720p': 0, '1080p': 1 };
// free / basic 最高 720P，pro / plus 及以上可导出 1080P
const TIER_MAX_RESOLUTION = { free: '720p', basic: '720p', pro: '1080p', plus: '1080p', admin: '1080p', dev: '1080p' };
// 每日导出配额（按任务创建次数计，取消的任务不占额度）
const DAILY_QUOTA = { free: 3, basic: 10, pro: 20, plus: 20, admin: 100, dev: 100 };
const LOGO_CANDIDATES = [
  '/www/wwwroot/kbitai.com.cn/public/LOGOkbitwater.png',
  '/www/wwwroot/kbitai.com.cn/aitools/architect/LOGOkbitwater.png',
  '/www/wwwroot/kbitai.com.cn/aitools/architect/public/LOGOkbitwater.png',
  path.join(__dirname, '../../public/LOGOkbitwater.png')
];

// 服务器 ffmpeg 装在宝塔目录，不在 PM2 的 PATH 中
const BIN_CANDIDATES = [
  process.env.FFMPEG_DIR,
  '/www/server/ffmpeg/ffmpeg-6.1',
  '/usr/local/ffmpeg/bin',
  '/usr/bin'
].filter(Boolean);

const resolveBin = (name) => {
  for (const dir of BIN_CANDIDATES) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return file;
  }
  return name;
};

const FFMPEG = resolveBin('ffmpeg');
const FFPROBE = resolveBin('ffprobe');

try {
  fs.mkdirSync(EXPORT_ROOT, { recursive: true });
} catch (err) {
  console.error('[videoExportJob] 创建导出目录失败:', err.message);
}

const queue = [];
const runningChildren = new Map();
const runningRequests = new Map();
const cancelledJobs = new Set();
let activeCount = 0;

/** 全局 validateRequest 会对字符串做 HTML 转义，URL 里的 / 和 & 会变成实体，这里还原 */
const decodeEntities = (value) => value
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
  .replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"')
  .replace(/&apos;|&#39;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>');

const sessionUserId = (user) => user?.user_id || user?.userId || user?.email || null;

/** 身份解析：签名令牌优先，旧会话兜底；仅用于归属，不代表已授权 */
const resolveSessionUser = (req) => {
  const token = req.headers['x-export-token'] || req.headers['x-session-token'];
  return decodeSession(token);
};

/** 服务端解析会员等级：只认可签名令牌，旧会话或过期会员按 free 处理 */
const getUserTier = async (req) => {
  const user = verifySession(req.headers['x-export-token']);
  const userId = sessionUserId(user);
  if (!userId) return 'free';
  try {
    const [rows] = await db.query(
      'SELECT user_tier, tier_expires_at FROM `kbit_users` WHERE id = ? OR email = ? LIMIT 1',
      [userId, userId]
    );
    const row = rows?.[0];
    if (!row) return 'free';
    if (row.tier_expires_at && new Date(row.tier_expires_at).getTime() < Date.now()) return 'free';
    return String(row.user_tier || 'free').toLowerCase();
  } catch {
    return 'free';
  }
};

const isNoWatermarkTier = (tier) => NO_WATERMARK_TIERS.includes(String(tier || 'free').toLowerCase());

/** 兼容旧调用：持有签名令牌且等级达标才允许无水印 */
const canExportWithoutWatermark = async (req) => isNoWatermarkTier(await getUserTier(req));

/** 任务归属：登录用户按账号，未登录按 IP + UA 摘要，任务 ID 不可猜测 */
const buildOwnerKey = (req) => {
  const user = resolveSessionUser(req);
  const userId = sessionUserId(user);
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.ip || '')
    .split(',')[0]
    .trim();
  const raw = userId ? `user:${userId}` : `anon:${ip}:${req.headers['user-agent'] || ''}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
};

const isPrivateHost = (host) => {
  if (!host) return true;
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h === '::1' || h === '[::1]') return true;
  const ip = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ip) return false;
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  return a === 10 || a === 127 || a === 0
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168);
};

const isPublicHttps = (raw) => {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !isPrivateHost(u.hostname);
  } catch {
    return false;
  }
};

/** 校验并还原地址列表，非法时抛出带 status 的错误 */
const normalizeUrls = (input) => {
  const urls = (Array.isArray(input) ? input : [])
    .map((item) => (typeof item === 'string' ? decodeEntities(item) : item));
  if (urls.length < MIN_SEGMENTS || urls.length > MAX_SEGMENTS) {
    const err = new Error(`请提供 ${MIN_SEGMENTS}-${MAX_SEGMENTS} 段视频 / Provide ${MIN_SEGMENTS}-${MAX_SEGMENTS} clips`);
    err.status = 400;
    throw err;
  }
  if (urls.some((u) => typeof u !== 'string' || !isPublicHttps(u))) {
    const err = new Error('视频地址不合法 / Invalid video URL');
    err.status = 400;
    throw err;
  }
  return urls;
};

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
  return { resolution, aspect, bitrate_kbps: bitrate, fps: DEFAULT_SPEC.fps };
};

/** 从数据库行还原规格，重试/恢复时沿用原参数 */
const specFromRow = (row) => {
  const resolution = SPEC_MATRIX[row?.resolution] ? row.resolution : DEFAULT_SPEC.resolution;
  const aspect = SPEC_MATRIX[resolution][row?.aspect] ? row.aspect : DEFAULT_SPEC.aspect;
  const bitrate = BITRATE_OPTIONS.includes(Number(row?.bitrate_kbps))
    ? Number(row.bitrate_kbps)
    : DEFAULT_SPEC.bitrate_kbps;
  return { resolution, aspect, bitrate_kbps: bitrate, fps: DEFAULT_SPEC.fps };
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
    console.warn('[videoExportJob] 磁盘告警未配置收件人（ALERT_EMAIL / SMTP_FROM）');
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
    console.warn('[videoExportJob] 磁盘告警邮件发送失败:', err.message);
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
  console.error(`[videoExportJob] 导出盘${info.status === 'critical' ? '空间不足' : '空间偏低'}：剩余 ${gb}GB（${EXPORT_ROOT}）`);
  await sendDiskAlert(info);
};

// 启动 5 秒后检查一次，之后每 30 分钟检查
setTimeout(() => { void monitorDisk(); }, 5000);
setInterval(() => { void monitorDisk(); }, 30 * 60 * 1000);

/** 下载远程文件，跟随最多 5 次重定向，onRatio 反馈字节进度；取消时可中断连接 */
const download = (url, dest, limit, onRatio, jobId, redirects = 0) => new Promise((resolve, reject) => {
  if (redirects > 5) return reject(new Error('重定向过多 / Too many redirects'));
  const client = url.startsWith('https:') ? https : http;
  const req = client.get(url, { timeout: 30000 }, (res) => {
    const release = () => {
      if (runningRequests.get(jobId) === req) runningRequests.delete(jobId);
    };
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      release();
      res.resume();
      const next = new URL(res.headers.location, url).toString();
      if (!isPublicHttps(next)) return reject(new Error('重定向地址不合法 / Invalid redirect'));
      return resolve(download(next, dest, limit, onRatio, jobId, redirects + 1));
    }
    if (status < 200 || status >= 300) {
      release();
      res.resume();
      return reject(new Error(`下载失败 HTTP ${status} / Download failed`));
    }
    const declared = Number(res.headers['content-length'] || 0);
    if (declared > limit) {
      release();
      res.resume();
      return reject(new Error('单段视频超过大小限制 / Clip too large'));
    }
    const file = fs.createWriteStream(dest);
    let size = 0;
    res.on('data', (chunk) => {
      size += chunk.length;
      if (declared > 0) onRatio?.(Math.min(1, size / declared));
      if (size > limit) {
        req.destroy();
        file.destroy();
        fs.unlink(dest, () => {});
        reject(new Error('单段视频超过大小限制 / Clip too large'));
      }
    });
    res.pipe(file);
    file.on('finish', () => { file.close(); release(); resolve(size); });
  });
  runningRequests.set(jobId, req);
  req.on('timeout', () => {
    runningRequests.delete(jobId);
    req.destroy();
    reject(new Error('下载超时 / Download timeout'));
  });
  req.on('error', (err) => {
    if (runningRequests.get(jobId) === req) runningRequests.delete(jobId);
    fs.unlink(dest, () => {});
    reject(err);
  });
});

const run = (args, timeout = 300000) => new Promise((resolve, reject) => {
  execFile(FFMPEG, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error) => {
    if (error) return reject(new Error(`FFmpeg 处理失败 / FFmpeg failed: ${error.message.split('\n')[0]}`));
    resolve();
  });
});

/** 带进度的 FFmpeg 执行：解析 -progress 的 out_time_ms，用于真实百分比 */
const runWithProgress = (args, { jobId, totalMs, onRatio }) => new Promise((resolve, reject) => {
  const child = spawn(FFMPEG, [...args.slice(0, -1), '-progress', 'pipe:1', '-nostats', args[args.length - 1]]);
  runningChildren.set(jobId, child);
  let settled = false;
  const finish = (err) => {
    if (settled) return;
    settled = true;
    runningChildren.delete(jobId);
    if (err) reject(err);
    else resolve();
  };
  child.stdout.on('data', (buf) => {
    if (!totalMs) return;
    const matches = String(buf).match(/out_time_ms=(\d+)/g);
    if (!matches) return;
    const micros = Number(matches[matches.length - 1].split('=')[1]);
    onRatio?.(Math.min(1, micros / 1000 / totalMs));
  });
  child.stderr.on('data', () => {});
  child.on('error', (err) => finish(err));
  child.on('close', (code, signal) => {
    if (cancelledJobs.has(jobId) || signal === 'SIGKILL') {
      const err = new Error('任务已取消 / Cancelled');
      err.cancelled = true;
      return finish(err);
    }
    if (code === 0) return finish();
    finish(new Error(`FFmpeg 处理失败 / FFmpeg failed (code ${code})`));
  });
});

const hasAudio = (file) => new Promise((resolve) => {
  execFile(FFPROBE, [
    '-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_type', '-of', 'default=nw=1:nk=1', file
  ], { timeout: 20000 }, (error, stdout) => {
    resolve(!error && String(stdout).trim() === 'audio');
  });
});

const probeDurationMs = (file) => new Promise((resolve) => {
  execFile(FFPROBE, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file
  ], { timeout: 20000 }, (error, stdout) => {
    const seconds = Number(String(stdout || '').trim());
    resolve(!error && seconds > 0 ? Math.round(seconds * 1000) : 0);
  });
});

/** 统一分辨率/比例/码率/帧率，保证 concat 可以直接拷贝封装 */
const normalize = async (input, output, onRatio, jobId, spec) => {
  const { width, height } = specDims(spec);
  const fps = spec.fps || DEFAULT_SPEC.fps;
  const bitrate = spec.bitrate_kbps || DEFAULT_SPEC.bitrate_kbps;
  const videoFilter = `scale=${width}:${height}:force_original_aspect_ratio=decrease,`
    + `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps}`;
  const withAudio = await hasAudio(input);
  const totalMs = await probeDurationMs(input);
  const args = withAudio
    ? ['-y', '-i', input]
    : ['-y', '-i', input, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];
  args.push('-vf', videoFilter);
  if (!withAudio) args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast',
    '-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.2)}k`, '-bufsize', `${bitrate * 2}k`,
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-movflags', '+faststart', output
  );
  await runWithProgress(args, { jobId, totalMs, onRatio });
};

const updateJob = (jobId, fields) => {
  const keys = Object.keys(fields);
  const sql = `UPDATE \`kbit_video_export_jobs\` SET ${keys.map((k) => `\`${k}\` = ?`).join(', ')} WHERE job_id = ?`;
  return db.query(sql, [...keys.map((k) => fields[k]), jobId]).catch(() => {});
};

const jobPayload = (row) => ({
  jobId: row.job_id,
  status: row.status,
  stage: row.stage || 'queued',
  progress: Number(row.progress) || 0,
  total: Number(row.total_segments) || 0,
  done: Number(row.done_segments) || 0,
  error: row.error || null,
  watermark: Boolean(row.watermark),
  resolution: row.resolution || DEFAULT_SPEC.resolution,
  aspect: row.aspect || DEFAULT_SPEC.aspect,
  bitrate: Number(row.bitrate_kbps) || DEFAULT_SPEC.bitrate_kbps,
  fps: Number(row.fps) || DEFAULT_SPEC.fps,
  fileSize: Number(row.file_size) || 0,
  createdAt: row.created_at || null,
  downloadUrl: row.status === 'done' && row.file_path
    ? `/api/video-merge/jobs/${row.job_id}/download`
    : null
});

const removeWorkDir = (jobId) => {
  fs.rm(path.join(EXPORT_ROOT, jobId), { recursive: true, force: true }, () => {});
};

/** 执行单个任务：下载 20 / 转码 65 / 合并 10 / 水印 5，按权重折算总进度 */
const runJob = async ({ jobId, urls, watermark, spec }) => {
  const workDir = path.join(EXPORT_ROOT, jobId);
  try {
    ensureDisk();
    fs.mkdirSync(workDir, { recursive: true });
    // 清理上次中断留下的半成品，避免把不完整文件当成已完成分段
    for (const name of fs.readdirSync(workDir)) {
      if (/^src_\d+\.mp4$/.test(name) || /^seg_\d+\.tmp\.mp4$/.test(name)) {
        fs.rmSync(path.join(workDir, name), { force: true });
      }
    }
    const total = urls.length;
    const totalWeight = total * 85 + 10 + (watermark ? 5 : 0);
    let doneWeight = 0;
    let stage = 'queued';
    let lastWrite = 0;

    const flush = (force = false) => {
      const now = Date.now();
      if (!force && now - lastWrite < 1200) return;
      lastWrite = now;
      const progress = Math.max(3, Math.min(96, 4 + Math.round((doneWeight / totalWeight) * 92)));
      return updateJob(jobId, { status: 'processing', stage, progress });
    };
    const setStage = (next) => {
      if (stage === next) return undefined;
      stage = next;
      return flush(true);
    };

    await setStage('downloading');
    const listLines = [];
    let totalBytes = 0;

    for (let i = 0; i < total; i += 1) {
      if (cancelledJobs.has(jobId)) {
        const err = new Error('任务已取消 / Cancelled');
        err.cancelled = true;
        throw err;
      }
      const base = i * 85;
      const input = path.join(workDir, `src_${i}.mp4`);
      const normalized = path.join(workDir, `seg_${i}.mp4`);
      const normalizedTmp = path.join(workDir, `seg_${i}.tmp.mp4`);
      listLines.push(`file '${normalized.replace(/'/g, "'\\''")}'`);

      // 断点续传：只有完整成型的段才跳过
      if (fs.existsSync(normalized) && fs.statSync(normalized).size > 0) {
        doneWeight = base + 85;
        await updateJob(jobId, { done_segments: i + 1 });
        await flush(true);
        continue;
      }

      await setStage('downloading');
      const size = await download(urls[i], input, MAX_SEGMENT_BYTES, (ratio) => {
        doneWeight = base + ratio * 20;
        flush();
      }, jobId);
      totalBytes += size;
      if (totalBytes > MAX_TOTAL_BYTES) throw new Error('视频总大小超过限制 / Total size too large');
      if (cancelledJobs.has(jobId)) {
        const err = new Error('任务已取消 / Cancelled');
        err.cancelled = true;
        throw err;
      }

      await setStage('transcoding');
      await normalize(input, normalizedTmp, (ratio) => {
        doneWeight = base + 20 + ratio * 65;
        flush();
      }, jobId, spec);
      fs.renameSync(normalizedTmp, normalized);
      fs.unlink(input, () => {});
      doneWeight = base + 85;
      await updateJob(jobId, { done_segments: i + 1 });
      await flush(true);
    }

    const listPath = path.join(workDir, 'list.txt');
    fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
    await setStage('merging');
    doneWeight = total * 85 + 2;
    await flush(true);

    const merged = path.join(workDir, 'merged.mp4');
    await run(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', merged]);
    doneWeight = total * 85 + 10;

    let output = merged;
    const logo = LOGO_CANDIDATES.find((p) => fs.existsSync(p));
    if (watermark && logo) {
      await setStage('watermarking');
      await flush(true);
      output = path.join(workDir, 'output.mp4');
      await run([
        '-y', '-i', merged, '-i', logo,
        '-filter_complex', '[1:v]scale=iw*0.30:-1,format=rgba,colorchannelmixer=aa=0.5[wm];[0:v][wm]overlay=W-w-20:H-h-20',
        '-metadata', 'title=AI Generated Content',
        '-metadata', 'software=KBITAI AI Image Architect',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'copy',
        '-movflags', '+faststart', output
      ]);
    }

    const stat = fs.statSync(output);
    await updateJob(jobId, {
      status: 'done',
      stage: 'done',
      progress: 100,
      file_path: output,
      file_size: stat.size,
      error: null
    });
  } catch (err) {
    console.error('[videoExportJob]', jobId, err.message);
    if (err.cancelled) {
      await updateJob(jobId, { status: 'cancelled', stage: 'cancelled', error: null });
    } else {
      removeWorkDir(jobId);
      await updateJob(jobId, {
        status: 'failed',
        stage: 'failed',
        error: String(err.message || err).slice(0, 500)
      });
    }
  }
};

const pump = () => {
  while (activeCount < MAX_ACTIVE && queue.length > 0) {
    const job = queue.shift();
    activeCount += 1;
    runJob(job)
      .catch((err) => updateJob(job.jobId, { status: 'failed', stage: 'failed', error: String(err.message || err).slice(0, 500) }))
      .finally(() => {
        activeCount = Math.max(0, activeCount - 1);
        cancelledJobs.delete(job.jobId);
        pump();
      });
  }
};

const findActiveByOwner = async (ownerKey) => {
  const [rows] = await db.query(
    "SELECT job_id FROM `kbit_video_export_jobs` WHERE owner_key = ? AND status IN ('queued','processing') LIMIT 1",
    [ownerKey]
  );
  return rows.length > 0;
};

/** 创建任务：同归属同时只允许 1 个进行中，其余排队；按会员等级校验当日配额与规格 */
const createJob = async ({ urls, watermark, ownerKey, tier = 'free', spec = DEFAULT_SPEC }) => {
  ensureDisk();
  if (await findActiveByOwner(ownerKey)) {
    const err = new Error('已有导出任务进行中，请等待完成 / An export is already running');
    err.status = 429;
    throw err;
  }
  const quota = await getQuota(ownerKey, tier);
  if (quota.remaining <= 0) {
    const err = new Error(`今日导出次数已用完（${quota.limit} 次），明日重置 / Daily export limit reached`);
    err.status = 429;
    err.quota = quota;
    throw err;
  }

  const jobId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
  await db.query(
    'INSERT INTO `kbit_video_export_jobs` (`job_id`,`owner_key`,`status`,`stage`,`progress`,`total_segments`,`watermark`,`urls_json`,`resolution`,`aspect`,`bitrate_kbps`,`fps`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      jobId, ownerKey, 'queued', 'queued', 0, urls.length, watermark ? 1 : 0,
      JSON.stringify(urls), spec.resolution, spec.aspect, spec.bitrate_kbps, spec.fps
    ]
  );
  queue.push({ jobId, urls, watermark, spec });
  pump();
  return {
    jobId,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    total: urls.length,
    done: 0,
    watermark,
    resolution: spec.resolution,
    aspect: spec.aspect,
    bitrate: spec.bitrate_kbps,
    fps: spec.fps,
    downloadUrl: null
  };
};

/** 导出历史：按归属返回最近的导出任务 */
const listJobs = async (ownerKey, limit = 20) => {
  const safe = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const [rows] = await db.query(
    'SELECT * FROM `kbit_video_export_jobs` WHERE owner_key = ? ORDER BY created_at DESC LIMIT ?',
    [ownerKey, safe]
  );
  return rows.map(jobPayload);
};

/** 查询任务（必须与创建者同归属） */
const getJob = async (jobId, ownerKey) => {
  const [rows] = await db.query(
    'SELECT * FROM `kbit_video_export_jobs` WHERE job_id = ? AND owner_key = ? LIMIT 1',
    [jobId, ownerKey]
  );
  return rows?.[0] ? jobPayload(rows[0]) : null;
};

/** 下载用：返回原始行，路由层校验状态与文件存在性 */
const getJobRow = async (jobId, ownerKey) => {
  const [rows] = await db.query(
    'SELECT * FROM `kbit_video_export_jobs` WHERE job_id = ? AND owner_key = ? LIMIT 1',
    [jobId, ownerKey]
  );
  return rows?.[0] || null;
};

/** 取消任务：排队中直接移除，处理中杀掉 FFmpeg 子进程 */
const cancelJob = async (jobId, ownerKey) => {
  const row = await getJobRow(jobId, ownerKey);
  if (!row) return null;
  if (['done', 'failed', 'cancelled'].includes(row.status)) return jobPayload(row);

  cancelledJobs.add(jobId);
  const index = queue.findIndex((item) => item.jobId === jobId);
  if (index >= 0) queue.splice(index, 1);
  const child = runningChildren.get(jobId);
  if (child) {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
  }
  const request = runningRequests.get(jobId);
  if (request) {
    try { request.destroy(); } catch { /* ignore */ }
    runningRequests.delete(jobId);
  }
  removeWorkDir(jobId);
  await updateJob(jobId, { status: 'cancelled', stage: 'cancelled', error: null });
  setTimeout(() => cancelledJobs.delete(jobId), 30000);
  return { ...jobPayload(row), status: 'cancelled', stage: 'cancelled' };
};

/** 失败/取消任务重新入队，复用原地址 */
const retryJob = async (jobId, ownerKey) => {
  const row = await getJobRow(jobId, ownerKey);
  if (!row) return null;
  if (!['failed', 'cancelled'].includes(row.status)) {
    const err = new Error('只有失败或已取消的任务可以重试 / Job cannot be retried');
    err.status = 409;
    throw err;
  }
  if (await findActiveByOwner(ownerKey)) {
    const err = new Error('已有导出任务进行中，请等待完成 / An export is already running');
    err.status = 429;
    throw err;
  }
  let urls = [];
  try { urls = JSON.parse(row.urls_json || '[]'); } catch { urls = []; }
  if (!Array.isArray(urls) || urls.length < MIN_SEGMENTS) {
    const err = new Error('任务缺少源地址，无法重试 / Missing source URLs');
    err.status = 409;
    throw err;
  }
  ensureDisk();
  cancelledJobs.delete(jobId);
  const spec = specFromRow(row);
  await updateJob(jobId, {
    status: 'queued',
    stage: 'queued',
    progress: 0,
    done_segments: 0,
    file_path: null,
    file_size: 0,
    error: null
  });
  queue.push({ jobId, urls, watermark: Boolean(row.watermark), spec });
  pump();
  return {
    jobId,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    total: urls.length,
    done: 0,
    watermark: Boolean(row.watermark),
    resolution: spec.resolution,
    aspect: spec.aspect,
    bitrate: spec.bitrate_kbps,
    fps: spec.fps,
    downloadUrl: null
  };
};

/** 服务重启：恢复排队/进行中的任务，超过重试上限则标记失败 */
const recoverJobs = async () => {
  try {
    const [rows] = await db.query(
      "SELECT * FROM `kbit_video_export_jobs` WHERE status IN ('queued','processing')"
    );
    for (const row of rows) {
      let urls = [];
      try { urls = JSON.parse(row.urls_json || '[]'); } catch { urls = []; }
      if (!Array.isArray(urls) || urls.length < MIN_SEGMENTS || Number(row.retry_count) >= MAX_RETRY) {
        await updateJob(row.job_id, {
          status: 'failed',
          stage: 'failed',
          error: '服务重启且无法继续恢复，请重新导出 / Cannot resume after restart'
        });
        continue;
      }
      await updateJob(row.job_id, {
        status: 'queued',
        stage: 'queued',
        progress: Math.max(3, Number(row.progress) || 0),
        retry_count: Number(row.retry_count) + 1
      });
      queue.push({ jobId: row.job_id, urls, watermark: Boolean(row.watermark), spec: specFromRow(row) });
    }
    if (rows.length > 0) {
      console.log(`[videoExportJob] 已恢复 ${rows.length} 个未完成任务`);
      pump();
    }
  } catch (err) {
    console.warn('[videoExportJob] 恢复任务失败:', err.message);
  }
};
recoverJobs();

/** 每小时清理 24 小时前的导出文件，48 小时后删除记录 */
const cleanup = async () => {
  try {
    const [rows] = await db.query(
      "SELECT job_id FROM `kbit_video_export_jobs` WHERE created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)"
    );
    rows.forEach((row) => removeWorkDir(row.job_id));
    await db.query("DELETE FROM `kbit_video_export_jobs` WHERE created_at < DATE_SUB(NOW(), INTERVAL 48 HOUR)");
  } catch (err) {
    console.warn('[videoExportJob] 清理过期任务失败:', err.message);
  }
};
setInterval(cleanup, 3600000);

module.exports = {
  MIN_SEGMENTS,
  MAX_SEGMENTS,
  DEFAULT_SPEC,
  normalizeUrls,
  normalizeSpec,
  buildOwnerKey,
  getUserTier,
  isNoWatermarkTier,
  canExportWithoutWatermark,
  getQuota,
  createJob,
  listJobs,
  getJob,
  getJobRow,
  cancelJob,
  retryJob,
  diskStatus,
  EXPORT_ROOT
};
