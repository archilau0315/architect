/**
 * 视频拼接导出（画布顺序合成一条 MP4）
 * POST /merge  { urls: string[], watermark?: boolean }
 * 流程：下载各段 -> 统一 1280x720/30fps/立体声 -> concat -> 可选水印 -> 直接回传文件流
 * 只允许 https 公网地址，禁止内网/本机，防止 SSRF。
 */
const express = require('express');
const router = express.Router();
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const https = require('https');
const db = require('../db');

const MIN_SEGMENTS = 2;
const MAX_SEGMENTS = 20;
const MAX_SEGMENT_BYTES = 300 * 1024 * 1024;
const MAX_TOTAL_BYTES = 800 * 1024 * 1024;
const MAX_ACTIVE = 2;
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

let activeCount = 0;

// 全局 validateRequest 会对字符串做 HTML 转义，URL 里的 / 和 & 会变成实体，这里还原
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

/** 下载远程文件，跟随最多 5 次重定向，边下边统计大小 */
const download = (url, dest, limit, redirects = 0) => new Promise((resolve, reject) => {
  if (redirects > 5) return reject(new Error('重定向过多'));
  const client = url.startsWith('https:') ? https : http;
  const req = client.get(url, { timeout: 30000 }, (res) => {
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      const next = new URL(res.headers.location, url).toString();
      if (!isPublicHttps(next)) return reject(new Error('重定向地址不合法'));
      return resolve(download(next, dest, limit, redirects + 1));
    }
    if (status < 200 || status >= 300) {
      res.resume();
      return reject(new Error(`下载失败 HTTP ${status}`));
    }
    const declared = Number(res.headers['content-length'] || 0);
    if (declared > limit) {
      res.resume();
      return reject(new Error('单段视频超过大小限制'));
    }
    const file = fs.createWriteStream(dest);
    let size = 0;
    res.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        file.destroy();
        fs.unlink(dest, () => {});
        reject(new Error('单段视频超过大小限制'));
      }
    });
    res.pipe(file);
    file.on('finish', () => { file.close(); resolve(size); });
  });
  req.on('timeout', () => { req.destroy(); reject(new Error('下载超时')); });
  req.on('error', (err) => { fs.unlink(dest, () => {}); reject(err); });
});

const run = (args, timeout = 180000) => new Promise((resolve, reject) => {
  execFile(FFMPEG, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error) => {
    if (error) return reject(new Error(`FFmpeg 处理失败: ${error.message.split('\n')[0]}`));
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

router.post('/', async (req, res) => {
  const urls = (Array.isArray(req.body?.urls) ? req.body.urls : [])
    .map((item) => (typeof item === 'string' ? decodeEntities(item) : item));
  // 只有具备无水印权限的会员才能去掉水印，其余一律加水印
  const watermark = req.body?.watermark === false
    ? !(await canExportWithoutWatermark(req))
    : true;

  if (urls.length < MIN_SEGMENTS || urls.length > MAX_SEGMENTS) {
    return res.status(400).json({ error: `请提供 ${MIN_SEGMENTS}-${MAX_SEGMENTS} 段视频 / Provide ${MIN_SEGMENTS}-${MAX_SEGMENTS} clips` });
  }
  if (urls.some((u) => typeof u !== 'string' || !isPublicHttps(u))) {
    return res.status(400).json({ error: '视频地址不合法 / Invalid video URL' });
  }
  if (activeCount >= MAX_ACTIVE) {
    return res.status(429).json({ error: '导出任务较多，请稍后重试 / Busy, try again later' });
  }

  activeCount += 1;
  const workDir = path.join(os.tmpdir(), `kbitai-merge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    activeCount = Math.max(0, activeCount - 1);
    fs.rm(workDir, { recursive: true, force: true }, () => {});
  };

  try {
    fs.mkdirSync(workDir, { recursive: true });
    const listLines = [];
    let total = 0;

    for (let i = 0; i < urls.length; i += 1) {
      const input = path.join(workDir, `src_${i}.mp4`);
      const normalized = path.join(workDir, `seg_${i}.mp4`);
      const size = await download(urls[i], input, MAX_SEGMENT_BYTES);
      total += size;
      if (total > MAX_TOTAL_BYTES) throw new Error('视频总大小超过限制 / Total size too large');
      await normalize(input, normalized);
      fs.unlink(input, () => {});
      listLines.push(`file '${normalized.replace(/'/g, "'\\''")}'`);
    }

    const listPath = path.join(workDir, 'list.txt');
    fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
    const merged = path.join(workDir, 'merged.mp4');
    await run(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', merged]);

    let output = merged;
    const logo = LOGO_CANDIDATES.find((p) => fs.existsSync(p));
    if (watermark && logo) {
      output = path.join(workDir, 'merged_wm.mp4');
      await run([
        '-y', '-i', merged, '-i', logo,
        '-filter_complex', '[1:v]scale=iw*0.30:-1,format=rgba,colorchannelmixer=aa=0.5[wm];[0:v][wm]overlay=W-w-20:H-h-20',
        '-metadata', 'title=AI Generated Content',
        '-metadata', 'software=KBITAI AI Image Architect',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'copy',
        '-movflags', '+faststart', output
      ]);
    }

    const filename = `Architect_Sequence_${Date.now()}.mp4`;
    res.download(output, filename, (err) => {
      cleanup();
      if (err && !res.headersSent) res.status(500).json({ error: '导出失败 / Export failed' });
    });
  } catch (err) {
    console.error('[videoMerge]', err);
    cleanup();
    if (!res.headersSent) res.status(500).json({ error: err.message || '拼接失败 / Merge failed' });
  }
});

module.exports = router;
