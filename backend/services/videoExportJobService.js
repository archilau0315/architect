/**
 * 异步视频拼接任务
 * 流程：按画布顺序下载各段 -> 统一 1280x720/30fps/立体声 -> concat -> 可选水印
 * 任务状态落库（kbit_video_export_jobs），前端轮询进度；输出文件保留 24 小时后清理。
 */
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const db = require('../db');

const MIN_SEGMENTS = 2;
const MAX_SEGMENTS = 20;
const MAX_SEGMENT_BYTES = 300 * 1024 * 1024;
const MAX_TOTAL_BYTES = 800 * 1024 * 1024;
const MAX_ACTIVE = 2;
const EXPORT_ROOT = path.join(os.tmpdir(), 'kbitai-exports');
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

/** 从 x-session-token 解析用户身份（与视频任务路由一致） */
const resolveSessionUser = (req) => {
  const token = req.headers['x-session-token'];
  if (!token || typeof token !== 'string') return null;
  try {
    const data = token.trim().startsWith('{')
      ? JSON.parse(token)
      : JSON.parse(Buffer.from(token, 'base64').toString('utf-8'));
    const userId = data.user_id || data.userId || data.email;
    return userId ? { userId } : null;
  } catch {
    return null;
  }
};

/** 服务端校验无水印权限，避免前端参数被绕过 */
const canExportWithoutWatermark = async (req) => {
  const user = resolveSessionUser(req);
  if (!user) return false;
  try {
    const [rows] = await db.query(
      'SELECT user_tier FROM `kbit_users` WHERE id = ? OR email = ? LIMIT 1',
      [user.userId, user.userId]
    );
    const tier = String(rows?.[0]?.user_tier || 'free').toLowerCase();
    return NO_WATERMARK_TIERS.includes(tier);
  } catch {
    return false;
  }
};

/** 任务归属：登录用户按账号，未登录按 IP + UA 摘要，任务 ID 不可猜测 */
const buildOwnerKey = (req) => {
  const user = resolveSessionUser(req);
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.ip || '')
    .split(',')[0]
    .trim();
  const raw = user ? `user:${user.userId}` : `anon:${ip}:${req.headers['user-agent'] || ''}`;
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

/** 下载远程文件，跟随最多 5 次重定向，边下边统计大小 */
const download = (url, dest, limit, redirects = 0) => new Promise((resolve, reject) => {
  if (redirects > 5) return reject(new Error('重定向过多 / Too many redirects'));
  const client = url.startsWith('https:') ? https : http;
  const req = client.get(url, { timeout: 30000 }, (res) => {
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      const next = new URL(res.headers.location, url).toString();
      if (!isPublicHttps(next)) return reject(new Error('重定向地址不合法 / Invalid redirect'));
      return resolve(download(next, dest, limit, redirects + 1));
    }
    if (status < 200 || status >= 300) {
      res.resume();
      return reject(new Error(`下载失败 HTTP ${status} / Download failed`));
    }
    const declared = Number(res.headers['content-length'] || 0);
    if (declared > limit) {
      res.resume();
      return reject(new Error('单段视频超过大小限制 / Clip too large'));
    }
    const file = fs.createWriteStream(dest);
    let size = 0;
    res.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        file.destroy();
        fs.unlink(dest, () => {});
        reject(new Error('单段视频超过大小限制 / Clip too large'));
      }
    });
    res.pipe(file);
    file.on('finish', () => { file.close(); resolve(size); });
  });
  req.on('timeout', () => { req.destroy(); reject(new Error('下载超时 / Download timeout')); });
  req.on('error', (err) => { fs.unlink(dest, () => {}); reject(err); });
});

const run = (args, timeout = 300000) => new Promise((resolve, reject) => {
  execFile(FFMPEG, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error) => {
    if (error) return reject(new Error(`FFmpeg 处理失败 / FFmpeg failed: ${error.message.split('\n')[0]}`));
    resolve();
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

const VIDEO_FILTER = 'scale=1280:720:force_original_aspect_ratio=decrease,'
  + 'pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30';

/** 统一分辨率/帧率/音频，保证 concat 可以直接拷贝封装 */
const normalize = async (input, output) => {
  const withAudio = await hasAudio(input);
  const args = withAudio
    ? ['-y', '-i', input]
    : ['-y', '-i', input, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];
  args.push('-vf', VIDEO_FILTER);
  if (!withAudio) args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-movflags', '+faststart', output
  );
  await run(args);
};

const updateJob = (jobId, fields) => {
  const keys = Object.keys(fields);
  const sql = `UPDATE \`kbit_video_export_jobs\` SET ${keys.map((k) => `\`${k}\` = ?`).join(', ')} WHERE job_id = ?`;
  return db.query(sql, [...keys.map((k) => fields[k]), jobId]).catch(() => {});
};

const jobPayload = (row) => ({
  jobId: row.job_id,
  status: row.status,
  progress: Number(row.progress) || 0,
  total: Number(row.total_segments) || 0,
  done: Number(row.done_segments) || 0,
  error: row.error || null,
  downloadUrl: row.status === 'done' && row.file_path
    ? `/api/video-merge/jobs/${row.job_id}/download`
    : null
});

/** 执行单个任务：按段推进进度 5% -> 90%，合并 91%，水印 95%，完成 100% */
const runJob = async ({ jobId, urls, watermark }) => {
  const workDir = path.join(EXPORT_ROOT, jobId);
  try {
    fs.mkdirSync(workDir, { recursive: true });
    await updateJob(jobId, { status: 'processing', progress: 3, error: null });

    const listLines = [];
    const total = urls.length;
    let totalBytes = 0;

    for (let i = 0; i < total; i += 1) {
      const input = path.join(workDir, `src_${i}.mp4`);
      const normalized = path.join(workDir, `seg_${i}.mp4`);
      const size = await download(urls[i], input, MAX_SEGMENT_BYTES);
      totalBytes += size;
      if (totalBytes > MAX_TOTAL_BYTES) throw new Error('视频总大小超过限制 / Total size too large');
      await normalize(input, normalized);
      fs.unlink(input, () => {});
      listLines.push(`file '${normalized.replace(/'/g, "'\\''")}'`);
      await updateJob(jobId, {
        done_segments: i + 1,
        progress: 5 + Math.round(((i + 1) / total) * 85)
      });
    }

    const listPath = path.join(workDir, 'list.txt');
    fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
    await updateJob(jobId, { progress: 91 });

    const merged = path.join(workDir, 'merged.mp4');
    await run(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', merged]);

    let output = merged;
    const logo = LOGO_CANDIDATES.find((p) => fs.existsSync(p));
    if (watermark && logo) {
      await updateJob(jobId, { progress: 95 });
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
      progress: 100,
      file_path: output,
      file_size: stat.size
    });
  } catch (err) {
    console.error('[videoExportJob]', jobId, err.message);
    fs.rm(workDir, { recursive: true, force: true }, () => {});
    await updateJob(jobId, {
      status: 'failed',
      error: String(err.message || err).slice(0, 500)
    });
  }
};

const pump = () => {
  while (activeCount < MAX_ACTIVE && queue.length > 0) {
    const job = queue.shift();
    activeCount += 1;
    runJob(job)
      .catch((err) => updateJob(job.jobId, { status: 'failed', error: String(err.message || err).slice(0, 500) }))
      .finally(() => {
        activeCount = Math.max(0, activeCount - 1);
        pump();
      });
  }
};

/** 创建任务：同一归属同时只允许 1 个进行中，其余排队 */
const createJob = async ({ urls, watermark, ownerKey }) => {
  const [running] = await db.query(
    "SELECT job_id FROM `kbit_video_export_jobs` WHERE owner_key = ? AND status IN ('queued','processing') LIMIT 1",
    [ownerKey]
  );
  if (running.length > 0) {
    const err = new Error('已有导出任务进行中，请等待完成 / An export is already running');
    err.status = 429;
    throw err;
  }

  const jobId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
  await db.query(
    'INSERT INTO `kbit_video_export_jobs` (`job_id`,`owner_key`,`status`,`progress`,`total_segments`,`watermark`) VALUES (?,?,?,?,?,?)',
    [jobId, ownerKey, 'queued', 0, urls.length, watermark ? 1 : 0]
  );
  queue.push({ jobId, urls, watermark });
  pump();
  return { jobId, status: 'queued', progress: 0, total: urls.length, done: 0 };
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

/** 服务重启后，遗留的排队/进行中任务无法继续，统一标记失败 */
const resetStaleJobs = () => {
  db.query(
    "UPDATE `kbit_video_export_jobs` SET status = 'failed', error = '服务重启，任务已取消 / Cancelled by restart' WHERE status IN ('queued','processing')"
  ).catch((err) => console.warn('[videoExportJob] 重置遗留任务失败:', err.message));
};
resetStaleJobs();

/** 每小时清理 24 小时前的导出文件，48 小时后删除记录 */
const cleanup = async () => {
  try {
    const [rows] = await db.query(
      "SELECT job_id FROM `kbit_video_export_jobs` WHERE created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)"
    );
    rows.forEach((row) => {
      fs.rm(path.join(EXPORT_ROOT, row.job_id), { recursive: true, force: true }, () => {});
    });
    await db.query("DELETE FROM `kbit_video_export_jobs` WHERE created_at < DATE_SUB(NOW(), INTERVAL 48 HOUR)");
  } catch (err) {
    console.warn('[videoExportJob] 清理过期任务失败:', err.message);
  }
};
setInterval(cleanup, 3600000);

module.exports = {
  MIN_SEGMENTS,
  MAX_SEGMENTS,
  normalizeUrls,
  buildOwnerKey,
  canExportWithoutWatermark,
  createJob,
  getJob,
  getJobRow,
  EXPORT_ROOT
};
