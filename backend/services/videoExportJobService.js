/**
 * 异步视频拼接任务（P0：持久化恢复 + 断点续传 + 真实进度 + 取消/重试）
 * 流程：按画布顺序下载各段 -> 统一 1280x720/30fps/立体声 -> concat -> 可选水印
 * 任务与源地址落库，服务重启后自动恢复；FFmpeg 进度实时写库；输出保留 24 小时。
 */
const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const db = require('../db');
const { DEFAULT_SPEC, normalizeSpec, specFromRow, specDims, getQuota } = require('./videoExportSpec');
const {
  EXPORT_ROOT,
  ensureDisk,
  diskStatus,
  startDiskMonitor,
  classifyError,
  recordOutcome,
  getStats,
  setRuntimeMetrics
} = require('./videoExportMonitor');
const { cleanupBgm } = require('./videoExportBgm');
const { saveSubtitle, resolveSubtitle, buildSubtitleFilter, cleanupSubtitles } = require('./videoExportSubtitle');
const { cleanupCovers } = require('./videoExportCover');
const { cleanupEdges } = require('./videoExportEdge');
const { verifySession, decodeSession } = require('./sessionToken');

const MIN_SEGMENTS = 2;
const MAX_SEGMENTS = 20;
const MAX_SEGMENT_BYTES = 300 * 1024 * 1024;
const MAX_TOTAL_BYTES = 800 * 1024 * 1024;
const MAX_ACTIVE = 2;
/** 同一用户同时排队/处理中的任务上限（批量导出单次最多 5 个项目） */
const MAX_ACTIVE_PER_OWNER = 5;
const MAX_RETRY = 2;
// 与无水印下载权限保持一致：pro / plus / admin / dev
const NO_WATERMARK_TIERS = ['pro', 'plus', 'admin', 'dev'];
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
// 把实时队列指标交给监控模块，并启动导出盘巡检
setRuntimeMetrics(() => ({ queueLength: queue.length, activeCount }));
startDiskMonitor();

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

/** 背景音乐音量：0-100，默认 30（占原声比例，混音后总音量不会削波） */
const clampVolume = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 30;
  return Math.min(100, Math.max(0, Math.round(num)));
};

const jobPayload = (row) => ({
  jobId: row.job_id,
  status: row.status,
  stage: row.stage || 'queued',
  progress: Number(row.progress) || 0,
  total: Number(row.total_segments) || 0,
  done: Number(row.done_segments) || 0,
  error: row.error || null,
  errorType: row.error_type || null,
  watermark: Boolean(row.watermark),
  resolution: row.resolution || DEFAULT_SPEC.resolution,
  aspect: row.aspect || DEFAULT_SPEC.aspect,
  bitrate: Number(row.bitrate_kbps) || DEFAULT_SPEC.bitrate_kbps,
  fps: Number(row.fps) || DEFAULT_SPEC.fps,
  transition: row.transition || DEFAULT_SPEC.transition,
  subtitle: Boolean(row.subtitle_path),
  subtitleName: row.subtitle_name || null,
  bgm: Boolean(row.bgm_path),
  bgmName: row.bgm_name || null,
  bgmVolume: row.bgm_path ? clampVolume(row.bgm_volume) : null,
  /** 封面来源：auto 自动首帧 / upload 用户上传（P1-2） */
  coverSource: row.cover_source || 'auto',
  /** 片头片尾（P1-2） */
  intro: Boolean(row.intro_path),
  introName: row.intro_name || null,
  outro: Boolean(row.outro_path),
  outroName: row.outro_name || null,
  fileSize: Number(row.file_size) || 0,
  createdAt: row.created_at || null,
  downloadUrl: row.status === 'done' && row.file_path
    ? `/api/video-merge/jobs/${row.job_id}/download`
    : null,
  coverUrl: row.status === 'done' && row.cover_path
    ? `/api/video-merge/jobs/${row.job_id}/cover`
    : null
});

const removeWorkDir = (jobId) => {
  fs.rm(path.join(EXPORT_ROOT, jobId), { recursive: true, force: true }, () => {});
};

/** 执行单个任务：下载 20 / 转码 65 / 合并 10 / 水印 5，按权重折算总进度 */
const runJob = async ({ jobId, urls, watermark, spec, bgm, subtitle, cover, intro, outro }) => {
  const workDir = path.join(EXPORT_ROOT, jobId);
  const startedAt = Date.now();
  let totalSegments = 0;
  let currentSegment = 0;
  let currentStage = 'queued';
  try {
    ensureDisk();
    fs.mkdirSync(workDir, { recursive: true });
    // 清理上次中断留下的半成品，避免把不完整文件当成已完成分段
    for (const name of fs.readdirSync(workDir)) {
      if (/^src_\d+\.mp4$/.test(name) || /^seg_\d+\.tmp\.mp4$/.test(name) || /^edge_\w+\.tmp\.mp4$/.test(name)) {
        fs.rmSync(path.join(workDir, name), { force: true });
      }
    }
    const total = urls.length;
    totalSegments = total;
    const hasIntro = Boolean(intro?.path && fs.existsSync(intro.path));
    const hasOutro = Boolean(outro?.path && fs.existsSync(outro.path));
    const edgeCount = (hasIntro ? 1 : 0) + (hasOutro ? 1 : 0);
    // 片头片尾与普通片段同权重，统一计入进度与拼接顺序
    const segTotal = total + edgeCount;
    const hasSubtitle = Boolean(subtitle?.path && fs.existsSync(subtitle.path));
    const willWatermark = Boolean(watermark) && LOGO_CANDIDATES.some((p) => fs.existsSync(p));
    const hasBgm = Boolean(bgm?.path && fs.existsSync(bgm.path));
    const totalWeight = segTotal * 80 + 10 + (hasSubtitle ? 5 : 0) + (willWatermark ? 5 : 0) + (hasBgm ? 5 : 0);
    let doneWeight = 0;
    let extraWeight = 0;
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
      currentStage = next;
      return flush(true);
    };

    await setStage('downloading');
    const order = [];
    let totalBytes = 0;

    // 片头：先统一规格再排到最前，保证与成片参数一致
    if (hasIntro) {
      await setStage('transcoding');
      const target = path.join(workDir, 'edge_intro.mp4');
      const targetTmp = path.join(workDir, 'edge_intro.tmp.mp4');
      if (!(fs.existsSync(target) && fs.statSync(target).size > 0)) {
        await normalize(intro.path, targetTmp, (ratio) => {
          doneWeight = ratio * 80;
          flush();
        }, jobId, spec);
        fs.renameSync(targetTmp, target);
      }
      doneWeight = 80;
      await flush(true);
      order.push(target);
    }

    for (let i = 0; i < total; i += 1) {
      if (cancelledJobs.has(jobId)) {
        const err = new Error('任务已取消 / Cancelled');
        err.cancelled = true;
        throw err;
      }
      const base = (hasIntro ? 80 : 0) + i * 80;
      currentSegment = i + 1;
      const input = path.join(workDir, `src_${i}.mp4`);
      const normalized = path.join(workDir, `seg_${i}.mp4`);
      const normalizedTmp = path.join(workDir, `seg_${i}.tmp.mp4`);

      // 断点续传：只有完整成型的段才跳过
      if (fs.existsSync(normalized) && fs.statSync(normalized).size > 0) {
        order.push(normalized);
        doneWeight = base + 80;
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
        doneWeight = base + 20 + ratio * 60;
        flush();
      }, jobId, spec);
      fs.renameSync(normalizedTmp, normalized);
      fs.unlink(input, () => {});
      order.push(normalized);
      doneWeight = base + 80;
      await updateJob(jobId, { done_segments: i + 1 });
      await flush(true);
    }

    // 片尾：排在所有片段之后
    if (hasOutro) {
      await setStage('transcoding');
      const target = path.join(workDir, 'edge_outro.mp4');
      const targetTmp = path.join(workDir, 'edge_outro.tmp.mp4');
      const base = (hasIntro ? 80 : 0) + total * 80;
      if (!(fs.existsSync(target) && fs.statSync(target).size > 0)) {
        await normalize(outro.path, targetTmp, (ratio) => {
          doneWeight = base + ratio * 80;
          flush();
        }, jobId, spec);
        fs.renameSync(targetTmp, target);
      }
      doneWeight = base + 80;
      order.push(target);
      await flush(true);
    }

    const listPath = path.join(workDir, 'list.txt');
    const listLines = order.map((file) => `file '${file.replace(/'/g, "'\\''")}'`);
    fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
    await setStage('merging');
    doneWeight = segTotal * 80 + 2;
    await flush(true);

    const merged = path.join(workDir, 'merged.mp4');
    const transition = spec.transition && spec.transition !== 'none' && order.length > 1 ? spec.transition : 'none';
    if (transition === 'none') {
      await run(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', merged]);
    } else {
      // 转场：视频 xfade + 音频 acrossfade，需重新编码；offset 按累计时长递减转场时长
      const TRANSITION_SEC = 0.5;
      const durations = [];
      for (let i = 0; i < order.length; i += 1) {
        durations.push((await probeDurationMs(order[i])) / 1000);
      }
      const args = ['-y'];
      order.forEach((file) => args.push('-i', file));
      const filters = [];
      let vLabel = '[0:v]';
      let aLabel = '[0:a]';
      let elapsed = durations[0];
      for (let i = 1; i < order.length; i += 1) {
        const offset = Math.max(0, elapsed - TRANSITION_SEC);
        filters.push(`${vLabel}[${i}:v]xfade=transition=${transition}:duration=${TRANSITION_SEC}:offset=${offset.toFixed(3)}[v${i}]`);
        filters.push(`${aLabel}[${i}:a]acrossfade=d=${TRANSITION_SEC}:c1=tri:c2=tri[a${i}]`);
        vLabel = `[v${i}]`;
        aLabel = `[a${i}]`;
        elapsed = elapsed + durations[i] - TRANSITION_SEC;
      }
      const bitrate = spec.bitrate_kbps || DEFAULT_SPEC.bitrate_kbps;
      args.push(
        '-filter_complex', filters.join(';'),
        '-map', vLabel, '-map', aLabel,
        '-c:v', 'libx264', '-preset', 'veryfast',
        '-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.2)}k`, '-bufsize', `${bitrate * 2}k`,
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
        '-movflags', '+faststart', merged
      );
      await runWithProgress(args, {
        jobId,
        totalMs: Math.max(1, elapsed * 1000),
        onRatio: (ratio) => {
          doneWeight = segTotal * 80 + ratio * 10;
          flush();
        }
      });
    }
    doneWeight = segTotal * 80 + 10;

    let output = merged;

    // 字幕：把 SRT 烧录进画面（需重新编码），放在水印之前
    if (hasSubtitle) {
      await setStage('subtitling');
      await flush(true);
      const subtitled = path.join(workDir, 'output_sub.mp4');
      const bitrate = spec.bitrate_kbps || DEFAULT_SPEC.bitrate_kbps;
      await run([
        '-y', '-i', output,
        '-vf', buildSubtitleFilter(subtitle.path),
        '-c:v', 'libx264', '-preset', 'veryfast',
        '-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.2)}k`, '-bufsize', `${bitrate * 2}k`,
        '-pix_fmt', 'yuv420p', '-c:a', 'copy',
        '-movflags', '+faststart', subtitled
      ]);
      output = subtitled;
      extraWeight += 5;
      doneWeight = segTotal * 80 + 10 + extraWeight;
    }

    const logo = LOGO_CANDIDATES.find((p) => fs.existsSync(p));
    if (watermark && logo) {
      await setStage('watermarking');
      await flush(true);
      const watermarked = path.join(workDir, 'output_wm.mp4');
      await run([
        '-y', '-i', output, '-i', logo,
        '-filter_complex', '[1:v]scale=iw*0.30:-1,format=rgba,colorchannelmixer=aa=0.5[wm];[0:v][wm]overlay=W-w-20:H-h-20',
        '-metadata', 'title=AI Generated Content',
        '-metadata', 'software=KBITAI AI Image Architect',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'copy',
        '-movflags', '+faststart', watermarked
      ]);
      output = watermarked;
      extraWeight += 5;
      doneWeight = segTotal * 80 + 10 + extraWeight;
    }

    // 背景音乐：循环铺满全片，默认 30% 音量，结尾 2 秒淡出；视频流直接拷贝不重编码
    if (bgm?.path && fs.existsSync(bgm.path)) {
      await setStage('mixing');
      await flush(true);
      const mixed = path.join(workDir, 'output_bgm.mp4');
      const durationMs = await probeDurationMs(output);
      const volume = clampVolume(bgm.volume) / 100;
      const fade = durationMs >= 4000 ? 2 : 1;
      const fadeStart = Math.max(0, durationMs / 1000 - fade);
      const bgmFilter = `[1:a]volume=${volume.toFixed(2)},afade=t=out:st=${fadeStart.toFixed(2)}:d=${fade}`;
      const withOriginal = await hasAudio(output);
      const filter = withOriginal
        ? `${bgmFilter}[bg];[0:a][bg]amix=inputs=2:duration=first:normalize=0[aout]`
        : `${bgmFilter}[aout]`;
      await run([
        '-y', '-i', output, '-stream_loop', '-1', '-i', bgm.path,
        '-filter_complex', filter,
        '-map', '0:v:0', '-map', '[aout]',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
        '-shortest', '-movflags', '+faststart', mixed
      ]);
      output = mixed;
      extraWeight += 5;
      doneWeight = segTotal * 80 + 10 + extraWeight;
    }

    // 合规隐式标识：AI 生成信息写入 MP4 元数据；无水印/带水印都执行，失败不影响成片
    try {
      const tagged = path.join(workDir, 'final_tagged.mp4');
      const generatedAt = new Date(startedAt).toISOString();
      await run([
        '-y', '-i', output,
        '-map', '0', '-c', 'copy',
        '-metadata', 'title=AI Generated Content',
        '-metadata', 'software=KBITAI AI Image Architect',
        '-metadata', `comment=AIGC; generator=KBITAI AI Image Architect; content_id=${jobId}; created=${generatedAt}`,
        '-metadata', `description=AI-generated content; content_id=${jobId}`,
        '-movflags', '+faststart+use_metadata_tags',
        tagged
      ]);
      if (fs.existsSync(tagged) && fs.statSync(tagged).size > 0) {
        const previous = output;
        output = tagged;
        if (previous !== tagged && fs.existsSync(previous)) fs.unlinkSync(previous);
      }
    } catch (tagErr) {
      console.warn('[videoExportJob] 写入 AI 元数据失败（不影响成片）:', jobId, tagErr.message);
    }

    // 封面：用户上传图等比缩放，否则截取成片首帧；失败不影响成片
    let coverPath = null;
    try {
      const coverOut = path.join(workDir, 'cover.jpg');
      const coverFilter = "scale='min(1280,iw)':-2";
      const source = cover?.path && fs.existsSync(cover.path) ? cover.path : null;
      if (source) {
        await run(['-y', '-i', source, '-frames:v', '1', '-vf', coverFilter, '-q:v', '2', coverOut]);
      } else {
        await run(['-y', '-ss', '0.5', '-i', output, '-frames:v', '1', '-vf', coverFilter, '-q:v', '2', coverOut]);
        // 超短视频可能截不到 0.5 秒，退回第一帧
        if (!fs.existsSync(coverOut) || fs.statSync(coverOut).size === 0) {
          await run(['-y', '-i', output, '-frames:v', '1', '-vf', coverFilter, '-q:v', '2', coverOut]);
        }
      }
      if (fs.existsSync(coverOut) && fs.statSync(coverOut).size > 0) coverPath = coverOut;
    } catch (coverErr) {
      console.warn('[videoExportJob] 生成封面失败:', jobId, coverErr.message);
    }

    const stat = fs.statSync(output);
    const duration = Date.now() - startedAt;
    await updateJob(jobId, {
      status: 'done',
      stage: 'done',
      progress: 100,
      file_path: output,
      file_size: stat.size,
      cover_path: coverPath,
      duration_ms: duration,
      failed_segment: null,
      error_stage: null,
      error_type: null,
      error: null
    });
    await recordOutcome({ jobId, status: 'done', durationMs: duration, resolution: spec.resolution });
  } catch (err) {
    console.error('[videoExportJob]', jobId, err.message);
    const duration = Date.now() - startedAt;
    if (err.cancelled) {
      await updateJob(jobId, { status: 'cancelled', stage: 'cancelled', error: null, duration_ms: duration });
    } else {
      removeWorkDir(jobId);
      const segInfo = currentSegment > 0 && totalSegments > 0
        ? `第 ${currentSegment}/${totalSegments} 段：`
        : '';
      const errorMessage = `${segInfo}${String(err.message || err)}`.slice(0, 500);
      const errorType = classifyError(errorMessage);
      await updateJob(jobId, {
        status: 'failed',
        stage: 'failed',
        error: errorMessage,
        error_type: errorType,
        failed_segment: currentSegment || null,
        error_stage: currentStage,
        duration_ms: duration
      });
      await recordOutcome({
        jobId,
        status: 'failed',
        durationMs: duration,
        error: errorMessage,
        resolution: spec.resolution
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

const countActiveByOwner = async (ownerKey) => {
  const [rows] = await db.query(
    "SELECT COUNT(*) AS total FROM `kbit_video_export_jobs` WHERE owner_key = ? AND status IN ('queued','processing')",
    [ownerKey]
  );
  return Number(rows[0]?.total || 0);
};

/** 同归属排队上限校验：超出则拒绝，避免单个用户占满队列 */
const assertOwnerQueueRoom = async (ownerKey) => {
  if (await countActiveByOwner(ownerKey) >= MAX_ACTIVE_PER_OWNER) {
    const err = new Error(`排队任务过多（最多 ${MAX_ACTIVE_PER_OWNER} 个），请等待完成 / Too many queued exports (max ${MAX_ACTIVE_PER_OWNER})`);
    err.status = 429;
    throw err;
  }
};

/** 片头片尾时长上限（毫秒） */
const MAX_EDGE_MS = 15000;

/** 校验片头片尾可读且不超过 15 秒 */
const assertEdgeDuration = async (edge, label) => {
  if (!edge?.path) return;
  const ms = await probeDurationMs(edge.path);
  if (!ms) {
    const err = new Error(`${label}视频无法读取 / Invalid ${label} video`);
    err.status = 400;
    throw err;
  }
  if (ms > MAX_EDGE_MS) {
    const err = new Error(`${label}不能超过 15 秒 / ${label} must be within 15s`);
    err.status = 400;
    throw err;
  }
};

/** 创建任务：同归属允许排队（最多 5 个），全局并发由 MAX_ACTIVE 控制；按会员等级校验当日配额与规格 */
const createJob = async ({
  urls, watermark, ownerKey, tier = 'free', spec = DEFAULT_SPEC,
  bgm = null, subtitle = null, cover = null, intro = null, outro = null
}) => {
  ensureDisk();
  await assertEdgeDuration(intro, '片头');
  await assertEdgeDuration(outro, '片尾');
  await assertOwnerQueueRoom(ownerKey);
  const quota = await getQuota(ownerKey, tier);
  if (quota.remaining <= 0) {
    const err = new Error(`今日导出次数已用完（${quota.limit} 次），明日重置 / Daily export limit reached`);
    err.status = 429;
    err.quota = quota;
    throw err;
  }

  const jobId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
  await db.query(
    'INSERT INTO `kbit_video_export_jobs` (`job_id`,`owner_key`,`status`,`stage`,`progress`,`total_segments`,`watermark`,`urls_json`,`resolution`,`aspect`,`bitrate_kbps`,`fps`,`transition`,`bgm_path`,`bgm_name`,`bgm_volume`,`subtitle_path`,`subtitle_name`,`cover_path`,`cover_source`,`intro_path`,`intro_name`,`outro_path`,`outro_name`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      jobId, ownerKey, 'queued', 'queued', 0, urls.length, watermark ? 1 : 0,
      JSON.stringify(urls), spec.resolution, spec.aspect, spec.bitrate_kbps, spec.fps, spec.transition || 'none',
      bgm?.path || null, bgm?.name || null, bgm ? clampVolume(bgm.volume) : 0,
      subtitle?.path || null, subtitle?.name || null,
      cover?.path || null, cover ? 'upload' : 'auto',
      intro?.path || null, intro?.name || null,
      outro?.path || null, outro?.name || null
    ]
  );
  queue.push({ jobId, urls, watermark, spec, bgm, subtitle, cover, intro, outro });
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
    transition: spec.transition || 'none',
    subtitle: Boolean(subtitle),
    subtitleName: subtitle?.name || null,
    bgm: Boolean(bgm),
    bgmName: bgm?.name || null,
    bgmVolume: bgm ? clampVolume(bgm.volume) : null,
    coverSource: cover ? 'upload' : 'auto',
    intro: Boolean(intro),
    introName: intro?.name || null,
    outro: Boolean(outro),
    outroName: outro?.name || null,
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
  await assertOwnerQueueRoom(ownerKey);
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
  // 背景音乐超过保留期会被清理，此时按无 BGM 重试并回写数据库
  const bgm = row.bgm_path && fs.existsSync(row.bgm_path)
    ? { path: row.bgm_path, name: row.bgm_name || 'bgm', volume: clampVolume(row.bgm_volume) }
    : null;
  const subtitle = row.subtitle_path && fs.existsSync(row.subtitle_path)
    ? { path: row.subtitle_path, name: row.subtitle_name || 'subtitle.srt' }
    : null;
  // 封面：仅用户上传的图需要复用，自动首帧每次重新截取
  const cover = row.cover_source === 'upload' && row.cover_path && fs.existsSync(row.cover_path)
    ? { path: row.cover_path, name: 'cover' }
    : null;
  // 片头片尾：文件过期则移除对应字段
  const intro = row.intro_path && fs.existsSync(row.intro_path)
    ? { path: row.intro_path, name: row.intro_name || 'intro' }
    : null;
  const outro = row.outro_path && fs.existsSync(row.outro_path)
    ? { path: row.outro_path, name: row.outro_name || 'outro' }
    : null;
  await updateJob(jobId, {
    status: 'queued',
    stage: 'queued',
    progress: 0,
    done_segments: 0,
    file_path: null,
    file_size: 0,
    error: null,
    ...(row.bgm_path && !bgm ? { bgm_path: null, bgm_name: null, bgm_volume: 0 } : {}),
    ...(row.subtitle_path && !subtitle ? { subtitle_path: null, subtitle_name: null } : {}),
    ...(row.cover_source === 'upload' && !cover ? { cover_path: null, cover_source: 'auto' } : {}),
    ...(row.intro_path && !intro ? { intro_path: null, intro_name: null } : {}),
    ...(row.outro_path && !outro ? { outro_path: null, outro_name: null } : {})
  });
  queue.push({ jobId, urls, watermark: Boolean(row.watermark), spec, bgm, subtitle, cover, intro, outro });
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
    transition: spec.transition || 'none',
    subtitle: Boolean(subtitle),
    subtitleName: subtitle?.name || null,
    bgm: Boolean(bgm),
    bgmName: bgm?.name || null,
    bgmVolume: bgm ? clampVolume(bgm.volume) : null,
    coverSource: cover ? 'upload' : 'auto',
    intro: Boolean(intro),
    introName: intro?.name || null,
    outro: Boolean(outro),
    outroName: outro?.name || null,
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
      const bgm = row.bgm_path && fs.existsSync(row.bgm_path)
        ? { path: row.bgm_path, name: row.bgm_name || 'bgm', volume: clampVolume(row.bgm_volume) }
        : null;
      const subtitle = row.subtitle_path && fs.existsSync(row.subtitle_path)
        ? { path: row.subtitle_path, name: row.subtitle_name || 'subtitle.srt' }
        : null;
      const cover = row.cover_source === 'upload' && row.cover_path && fs.existsSync(row.cover_path)
        ? { path: row.cover_path, name: 'cover' }
        : null;
      const intro = row.intro_path && fs.existsSync(row.intro_path)
        ? { path: row.intro_path, name: row.intro_name || 'intro' }
        : null;
      const outro = row.outro_path && fs.existsSync(row.outro_path)
        ? { path: row.outro_path, name: row.outro_name || 'outro' }
        : null;
      queue.push({
        jobId: row.job_id, urls, watermark: Boolean(row.watermark), spec: specFromRow(row), bgm, subtitle, cover, intro, outro
      });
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
    cleanupBgm();
    cleanupSubtitles();
    cleanupCovers();
    cleanupEdges();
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
  getStats,
  EXPORT_ROOT
};

