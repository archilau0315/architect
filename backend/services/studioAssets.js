/**
 * Studio 产物落盘（P1）
 * 职责：把生成结果（图片 / 视频 / PPTX / HTML）写入 uploads/studio，返回可访问地址。
 * 说明：目录独立于 upload.js 的临时清理逻辑（该逻辑只清顶层文件，不动子目录）。
 */
const fs = require('fs');
const path = require('path');

const STUDIO_DIR = path.join(__dirname, '../uploads/studio');
if (!fs.existsSync(STUDIO_DIR)) fs.mkdirSync(STUDIO_DIR, { recursive: true });

// 产物对外访问基地址：生产为 api.kbitai.com.cn，本地联调可用 .env 覆盖
const PUBLIC_BASE = (process.env.STUDIO_PUBLIC_BASE || 'https://api.kbitai.com.cn').replace(/\/+$/, '');

function publicUrl(filename) {
  return `${PUBLIC_BASE}/api/upload/studio/${filename}`;
}

function safeName(filename) {
  return path.basename(String(filename || '')).replace(/[^\w.\-]/g, '_');
}

/** 保存二进制内容，返回公网地址 */
function saveBuffer(buffer, filename) {
  const name = safeName(filename);
  if (!name) throw new Error('文件名不合法');
  fs.writeFileSync(path.join(STUDIO_DIR, name), buffer);
  return publicUrl(name);
}

/** 保存 data URL / 纯 base64，返回公网地址 */
function saveBase64(b64, filename) {
  const raw = String(b64 || '');
  const payload = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  if (!payload) throw new Error('图片内容为空');
  return saveBuffer(Buffer.from(payload, 'base64'), filename);
}

/** 保存纯文本（HTML 等） */
function saveText(text, filename) {
  return saveBuffer(Buffer.from(String(text || ''), 'utf8'), filename);
}

module.exports = { STUDIO_DIR, publicUrl, saveBuffer, saveBase64, saveText };
