/**
 * 视频合并（纯本地 FFmpeg，供流程「成果输出」使用）
 * 流程：逐段下载 -> 统一 1280x720 / 30fps / AAC -> concat 拷贝封装 -> 落盘到 uploads/studio
 * 与导出中心（videoExportJobService）不同：不走导出配额、不加水印，产物地址可直接播放。
 */
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { saveBuffer } = require('./studioAssets');

const MAX_CLIPS = 20;
const MAX_CLIP_BYTES = 300 * 1024 * 1024;
const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const BITRATE = 2500;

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

const isHttpUrl = (value) => /^https?:\/\/\S+$/i.test(String(value || ''));

const execBin = (bin, args, timeout = 60000) => new Promise((resolve, reject) => {
  execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
    if (error) return reject(error);
    resolve(String(stdout || ''));
  });
});

/** 下载单段视频（跟随最多 5 次重定向，超限中断） */
const download = (url, dest, redirects = 0) => new Promise((resolve, reject) => {
  if (redirects > 5) return reject(new Error('视频地址重定向过多'));
  const client = url.startsWith('https:') ? https : http;
  const req = client.get(url, { timeout: 30000 }, (res) => {
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      const next = new URL(res.headers.location, url).toString();
      return resolve(download(next, dest, redirects + 1));
    }
    if (status < 200 || status >= 300) {
      res.resume();
      return reject(new Error(`视频下载失败 HTTP ${status}`));
    }
    if (Number(res.headers['content-length'] || 0) > MAX_CLIP_BYTES) {
      res.resume();
      return reject(new Error('单段视频超过 300MB，无法合并'));
    }
    const file = fs.createWriteStream(dest);
    let size = 0;
    res.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_CLIP_BYTES) {
        req.destroy();
        file.destroy();
        fs.unlink(dest, () => {});
        reject(new Error('单段视频超过 300MB，无法合并'));
      }
    });
    res.pipe(file);
    file.on('finish', () => { file.close(); resolve(size); });
  });
  req.on('timeout', () => {
    req.destroy();
    reject(new Error('视频下载超时'));
  });
  req.on('error', (err) => {
    fs.unlink(dest, () => {});
    reject(err);
  });
});

const hasAudio = async (file) => {
  try {
    const out = await execBin(FFPROBE, [
      '-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_type', '-of', 'default=nw=1:nk=1', file
    ]);
    return out.includes('audio');
  } catch {
    return false;
  }
};

const durationMs = async (file) => {
  try {
    const out = await execBin(FFPROBE, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file
    ]);
    return Math.round((Number(out.trim()) || 0) * 1000);
  } catch {
    return 0;
  }
};

/** 转成统一规格，保证 concat 可以直接流拷贝封装 */
const normalizeSegment = async (input, output, onRatio) => {
  const withAudio = await hasAudio(input);
  const totalMs = await durationMs(input);
  const filter = `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,`
    + `pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${FPS}`;
  const args = ['-y', '-i', input];
  if (!withAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
  args.push('-vf', filter);
  if (!withAudio) args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${BITRATE}k`,
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-movflags', '+faststart',
    '-progress', 'pipe:1', '-nostats',
    output
  );

  await new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args);
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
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
    child.on('close', (code) => finish(code === 0 ? null : new Error(`FFmpeg 转码失败（code ${code}）`)));
  });
  return totalMs;
};

/** 按顺序拼接（各段已统一规格，直接流拷贝） */
const concatSegments = (listFile, output) => execBin(
  FFMPEG,
  ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', output],
  600000
);

/**
 * 合并多段视频为一条成片
 * @param {{clips: Array<string|{url?: string}>, filename?: string, onProgress?: (ratio:number)=>void}} options
 * @returns {Promise<{url: string, seconds: number, segments: number}>}
 */
async function mergeClips({ clips, filename, onProgress }) {
  const urls = (Array.isArray(clips) ? clips : [])
    .map((item) => (typeof item === 'string' ? item : item?.url))
    .filter((url) => isHttpUrl(url));

  if (urls.length === 0) throw new Error('没有可合并的视频地址');
  if (urls.length > MAX_CLIPS) throw new Error(`一次最多合并 ${MAX_CLIPS} 段视频`);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbit-merge-'));
  try {
    const segFiles = [];
    let totalMs = 0;
    // 0~90% 用于下载与逐段转码，每段均分
    const slice = 0.9 / urls.length;
    for (let index = 0; index < urls.length; index += 1) {
      const src = path.join(workDir, `src_${index}.mp4`);
      const seg = path.join(workDir, `seg_${index}.mp4`);
      const base = index * slice;
      onProgress?.(base);
      await download(urls[index], src);
      totalMs += await normalizeSegment(src, seg, (ratio) => {
        onProgress?.(base + ratio * slice);
      });
      fs.rmSync(src, { force: true });
      segFiles.push(seg);
    }

    const listFile = path.join(workDir, 'list.txt');
    fs.writeFileSync(listFile, segFiles.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    const merged = path.join(workDir, 'merged.mp4');
    onProgress?.(0.95);
    await concatSegments(listFile, merged);
    onProgress?.(1);

    const buffer = fs.readFileSync(merged);
    const url = saveBuffer(buffer, filename || `merge-${Date.now()}.mp4`);
    return { url, seconds: Math.round(totalMs / 1000), segments: urls.length };
  } finally {
    fs.rm(workDir, { recursive: true, force: true }, () => {});
  }
}

module.exports = { mergeClips, MERGE_MAX_CLIPS: MAX_CLIPS };
