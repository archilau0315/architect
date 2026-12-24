/**
 * Studio 产物落盘（P1）
 * 职责：把生成结果（图片 / 视频 / PPTX / HTML）写入 uploads/studio，返回可访问地址。
 * 说明：目录独立于 upload.js 的临时清理逻辑（该逻辑只清顶层文件，不动子目录）。
 *      传 userId 时落 uploads/studio/<userId>/，实现「作品页」按用户隔离。
 */
const fs = require('fs');
const path = require('path');

const STUDIO_DIR = path.join(__dirname, '../uploads/studio');
if (!fs.existsSync(STUDIO_DIR)) fs.mkdirSync(STUDIO_DIR, { recursive: true });

// 产物对外访问基地址：生产为 api.kbitai.com.cn，本地联调可用 .env 覆盖
const PUBLIC_BASE = (process.env.STUDIO_PUBLIC_BASE || 'https://api.kbitai.com.cn').replace(/\/+$/, '');

function publicUrl(relPath) {
  return `${PUBLIC_BASE}/api/upload/studio/${relPath}`;
}

function safeName(filename) {
  return path.basename(String(filename || '')).replace(/[^\w.\-]/g, '_');
}

/** 用户子目录；没有 userId 时回落到根目录（历史文件兼容） */
function ownerDir(userId) {
  const id = String(userId || '').replace(/[^\w-]/g, '');
  if (!id) return STUDIO_DIR;
  const dir = path.join(STUDIO_DIR, id);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** 保存二进制内容，返回公网地址 */
function saveBuffer(buffer, filename, userId) {
  const name = safeName(filename);
  if (!name) throw new Error('文件名不合法');
  const dir = ownerDir(userId);
  fs.writeFileSync(path.join(dir, name), buffer);
  return publicUrl(dir === STUDIO_DIR ? name : `${path.basename(dir)}/${name}`);
}

/** 保存 data URL / 纯 base64，返回公网地址 */
function saveBase64(b64, filename, userId) {
  const raw = String(b64 || '');
  const payload = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  if (!payload) throw new Error('图片内容为空');
  return saveBuffer(Buffer.from(payload, 'base64'), filename, userId);
}

/** 保存纯文本（HTML 等） */
function saveText(text, filename, userId) {
  return saveBuffer(Buffer.from(String(text || ''), 'utf8'), filename, userId);
}

module.exports = { STUDIO_DIR, publicUrl, ownerDir, saveBuffer, saveBase64, saveText };
