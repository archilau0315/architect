/**
 * 片头 / 片尾视频上传与解析（P1-2 子模块）
 * 用户自行上传片头/片尾短片，统一规格后参与拼接；24 小时后随导出任务清理。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EXPORT_ROOT } = require('./videoExportMonitor');

const EDGE_DIR = path.join(EXPORT_ROOT, '_edges');
const MAX_EDGE_BYTES = 30 * 1024 * 1024;
const ALLOWED_EXT = ['.mp4', '.mov', '.m4v', '.webm'];
const EXT_BY_MIME = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/webm': '.webm'
};

try {
  fs.mkdirSync(EDGE_DIR, { recursive: true });
} catch (err) {
  console.error('[videoExportEdge] 创建目录失败:', err.message);
}

const ownerHash = (ownerKey) => crypto.createHash('sha256')
  .update(String(ownerKey || ''))
  .digest('hex')
  .slice(0, 16);

const cleanName = (originalName) => {
  const base = path.basename(String(originalName || 'edge'));
  return base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'edge';
};

const pickExt = (originalName, mime) => {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (ALLOWED_EXT.includes(ext)) return ext;
  return EXT_BY_MIME[String(mime || '').toLowerCase()] || null;
};

/** 保存上传的片头/片尾，返回 { id, name, size }；格式/大小不合法时抛出带 status 的错误 */
const saveEdge = ({ ownerKey, buffer, mime, originalName }) => {
  if (!buffer || !buffer.length) {
    const err = new Error('请选择视频文件 / Please choose a video');
    err.status = 400;
    throw err;
  }
  if (buffer.length > MAX_EDGE_BYTES) {
    const err = new Error('片头片尾不能超过 30MB / Intro/outro must be under 30MB');
    err.status = 413;
    throw err;
  }
  const ext = pickExt(originalName, mime);
  if (!ext) {
    const err = new Error('仅支持 mp4 / mov / m4v / webm / Unsupported video format');
    err.status = 415;
    throw err;
  }
  const hash = ownerHash(ownerKey);
  const id = crypto.randomBytes(16).toString('hex');
  const file = path.join(EDGE_DIR, `${hash}_${id}${ext}`);
  const metaFile = path.join(EDGE_DIR, `${hash}_${id}.json`);
  const displayName = cleanName(originalName);
  fs.writeFileSync(file, buffer);
  fs.writeFileSync(metaFile, JSON.stringify({
    id, hash, file, name: displayName, size: buffer.length, createdAt: Date.now()
  }), 'utf8');
  return { id, name: displayName, size: buffer.length };
};

/** 解析当前归属上传的片头/片尾；不存在、已过期或不属于本人时返回 null */
const resolveEdge = (ownerKey, edgeId) => {
  const id = String(edgeId || '').trim();
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const hash = ownerHash(ownerKey);
  const metaFile = path.join(EDGE_DIR, `${hash}_${id}.json`);
  if (!fs.existsSync(metaFile)) return null;
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch {
    return null;
  }
  if (!meta || meta.hash !== hash || !meta.file) return null;
  if (path.dirname(meta.file) !== EDGE_DIR || !fs.existsSync(meta.file)) return null;
  return { id, name: meta.name || 'edge', path: meta.file };
};

/** 清理 24 小时前的片头/片尾文件（与导出文件保留期一致） */
const cleanupEdges = () => {
  const maxAge = 24 * 60 * 60 * 1000;
  const now = Date.now();
  let names = [];
  try {
    names = fs.readdirSync(EDGE_DIR);
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(EDGE_DIR, name);
    try {
      if (now - fs.statSync(file).mtimeMs > maxAge) fs.rmSync(file, { force: true });
    } catch {
      /* 单个文件清理失败不影响其余文件 */
    }
  }
};

module.exports = {
  EDGE_DIR,
  MAX_EDGE_BYTES,
  saveEdge,
  resolveEdge,
  cleanupEdges
};
