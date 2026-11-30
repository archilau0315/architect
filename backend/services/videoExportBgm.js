/**
 * 背景音乐（BGM）上传与解析（P1-2 子模块）
 * 仅支持用户自行上传 mp3 / m4a / wav，不提供曲库，规避版权风险。
 * 文件按任务归属隔离存放在导出盘 _bgm 目录，24 小时后随导出任务一起清理。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EXPORT_ROOT } = require('./videoExportMonitor');

const BGM_DIR = path.join(EXPORT_ROOT, '_bgm');
const MAX_BGM_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXT = ['.mp3', '.m4a', '.wav'];
const EXT_BY_MIME = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.m4a',
  'audio/wav': '.wav',
  'audio/wave': '.wav',
  'audio/x-wav': '.wav'
};

try {
  fs.mkdirSync(BGM_DIR, { recursive: true });
} catch (err) {
  console.error('[videoExportBgm] 创建目录失败:', err.message);
}

const ownerHash = (ownerKey) => crypto.createHash('sha256')
  .update(String(ownerKey || ''))
  .digest('hex')
  .slice(0, 16);

const pickExt = (originalName, mime) => {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (ALLOWED_EXT.includes(ext)) return ext;
  return EXT_BY_MIME[String(mime || '').toLowerCase()] || null;
};

const cleanName = (originalName) => {
  const base = path.basename(String(originalName || 'bgm'));
  return base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'bgm';
};

/** 保存上传的音乐，返回 { id, name, size }；格式/大小不合法时抛出带 status 的错误 */
const saveBgm = ({ ownerKey, buffer, mime, originalName }) => {
  if (!buffer || !buffer.length) {
    const err = new Error('请选择背景音乐文件 / Please choose an audio file');
    err.status = 400;
    throw err;
  }
  if (buffer.length > MAX_BGM_BYTES) {
    const err = new Error('背景音乐不能超过 20MB / BGM must be under 20MB');
    err.status = 413;
    throw err;
  }
  const ext = pickExt(originalName, mime);
  if (!ext) {
    const err = new Error('仅支持 mp3 / m4a / wav / Only mp3, m4a or wav is supported');
    err.status = 415;
    throw err;
  }
  const hash = ownerHash(ownerKey);
  const id = crypto.randomBytes(16).toString('hex');
  const file = path.join(BGM_DIR, `${hash}_${id}${ext}`);
  // 元数据固定为 <hash>_<id>.json，方便按 id 直接定位，避免与音频扩展名混在一起
  const metaFile = path.join(BGM_DIR, `${hash}_${id}.json`);
  fs.writeFileSync(file, buffer);
  fs.writeFileSync(metaFile, JSON.stringify({
    id,
    hash,
    file,
    name: cleanName(originalName),
    size: buffer.length,
    createdAt: Date.now()
  }), 'utf8');
  return { id, name: cleanName(originalName), size: buffer.length };
};

/** 解析当前归属上传的音乐；不存在、已过期或不属于本人时返回 null */
const resolveBgm = (ownerKey, bgmId) => {
  const id = String(bgmId || '').trim();
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const hash = ownerHash(ownerKey);
  const metaFile = path.join(BGM_DIR, `${hash}_${id}.json`);
  if (!fs.existsSync(metaFile)) return null;
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch {
    return null;
  }
  if (!meta || meta.hash !== hash || !meta.file) return null;
  // 只认可 _bgm 目录内的文件，避免元数据被篡改后读取任意路径
  if (path.dirname(meta.file) !== BGM_DIR || !fs.existsSync(meta.file)) return null;
  return { id, name: meta.name || 'bgm', path: meta.file };
};

/** 清理 24 小时前的背景音乐（与导出文件保留期一致） */
const cleanupBgm = () => {
  const maxAge = 24 * 60 * 60 * 1000;
  const now = Date.now();
  let names = [];
  try {
    names = fs.readdirSync(BGM_DIR);
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(BGM_DIR, name);
    try {
      if (now - fs.statSync(file).mtimeMs > maxAge) fs.rmSync(file, { force: true });
    } catch {
      /* 单个文件清理失败不影响其余文件 */
    }
  }
};

module.exports = {
  BGM_DIR,
  MAX_BGM_BYTES,
  saveBgm,
  resolveBgm,
  cleanupBgm
};
