/**
 * 封面图片上传与解析（P1-2 子模块）
 * 用户可上传 jpg / png / webp 作为封面；不传则由成片首帧自动生成。
 * 文件按任务归属隔离存放在导出盘 _covers 目录，24 小时后随导出任务一起清理。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EXPORT_ROOT } = require('./videoExportMonitor');

const COVER_DIR = path.join(EXPORT_ROOT, '_covers');
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

try {
  fs.mkdirSync(COVER_DIR, { recursive: true });
} catch (err) {
  console.error('[videoExportCover] 创建目录失败:', err.message);
}

const ownerHash = (ownerKey) => crypto.createHash('sha256')
  .update(String(ownerKey || ''))
  .digest('hex')
  .slice(0, 16);

const cleanName = (originalName) => {
  const base = path.basename(String(originalName || 'cover'));
  return base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'cover';
};

const pickExt = (originalName, mime) => {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (ALLOWED_EXT.includes(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  return EXT_BY_MIME[String(mime || '').toLowerCase()] || null;
};

/** 保存上传的封面，返回 { id, name, size }；格式/大小不合法时抛出带 status 的错误 */
const saveCover = ({ ownerKey, buffer, mime, originalName }) => {
  if (!buffer || !buffer.length) {
    const err = new Error('请选择封面图片 / Please choose an image');
    err.status = 400;
    throw err;
  }
  if (buffer.length > MAX_COVER_BYTES) {
    const err = new Error('封面不能超过 5MB / Cover must be under 5MB');
    err.status = 413;
    throw err;
  }
  const ext = pickExt(originalName, mime);
  if (!ext) {
    const err = new Error('仅支持 jpg / png / webp / Only jpg, png or webp is supported');
    err.status = 415;
    throw err;
  }
  const hash = ownerHash(ownerKey);
  const id = crypto.randomBytes(16).toString('hex');
  const file = path.join(COVER_DIR, `${hash}_${id}${ext}`);
  // 元数据固定为 <hash>_<id>.json，便于按 id 直接定位
  const metaFile = path.join(COVER_DIR, `${hash}_${id}.json`);
  const displayName = cleanName(originalName);
  fs.writeFileSync(file, buffer);
  fs.writeFileSync(metaFile, JSON.stringify({
    id, hash, file, name: displayName, size: buffer.length, createdAt: Date.now()
  }), 'utf8');
  return { id, name: displayName, size: buffer.length };
};

/** 解析当前归属上传的封面；不存在、已过期或不属于本人时返回 null */
const resolveCover = (ownerKey, coverId) => {
  const id = String(coverId || '').trim();
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const hash = ownerHash(ownerKey);
  const metaFile = path.join(COVER_DIR, `${hash}_${id}.json`);
  if (!fs.existsSync(metaFile)) return null;
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch {
    return null;
  }
  if (!meta || meta.hash !== hash || !meta.file) return null;
  // 只认可 _covers 目录内的文件，避免元数据被篡改后读取任意路径
  if (path.dirname(meta.file) !== COVER_DIR || !fs.existsSync(meta.file)) return null;
  return { id, name: meta.name || 'cover', path: meta.file };
};

/** 清理 24 小时前的封面图片（与导出文件保留期一致） */
const cleanupCovers = () => {
  const maxAge = 24 * 60 * 60 * 1000;
  const now = Date.now();
  let names = [];
  try {
    names = fs.readdirSync(COVER_DIR);
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(COVER_DIR, name);
    try {
      if (now - fs.statSync(file).mtimeMs > maxAge) fs.rmSync(file, { force: true });
    } catch {
      /* 单个文件清理失败不影响其余文件 */
    }
  }
};

module.exports = {
  COVER_DIR,
  MAX_COVER_BYTES,
  saveCover,
  resolveCover,
  cleanupCovers
};
