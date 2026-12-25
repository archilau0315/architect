/**
 * 知识库图片入库（图片直接上传）
 * 职责：一批图片 → 建一个「图集」来源 → 落盘 uploads/studio/<userId>/ → 资产表登记图名。
 * 说明：图名（caption）取原文件名去扩展名；path 为服务器绝对路径，供资产读取与参考图挑选使用。
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { ownerDir } = require('./studioAssets');

const IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

function bad(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** multer 对中文文件名按 latin1 解码，这里还原成 utf8，避免图名乱码 */
function decodeName(name) {
  const s = String(name || '');
  if (!/[\u0080-\u00ff]/.test(s)) return s;
  try {
    const t = Buffer.from(s, 'latin1').toString('utf8');
    return t.includes(String.fromCharCode(0xfffd)) ? s : t;
  } catch {
    return s;
  }
}

/** 图名：去路径、去扩展名，保留中文与空格 */
function captionOf(filename) {
  const base = path.basename(decodeName(filename));
  return base.replace(/\.[^.]+$/, '').trim().slice(0, 200) || '未命名图';
}

async function ingestImages({ userId, projectId = null, files = [], grantId = null }) {
  if (!files.length) throw bad('CONTENT_REQUIRED', '没有选择图片');
  const images = files.filter((f) => IMAGE_MIME[path.extname(decodeName(f.originalname)).toLowerCase()]);
  if (images.length !== files.length) throw bad('UNSUPPORTED_FILE', '仅支持 jpg / png / webp / gif，请与其它文件分开上传');

  const totalBytes = images.reduce((sum, f) => sum + (f.size || f.buffer.length), 0);
  const firstCaption = captionOf(images[0].originalname);
  const name = images.length === 1 ? firstCaption : `${firstCaption} 等 ${images.length} 张`;

  const [result] = await db.query(
    `INSERT INTO kbit_knowledge_sources (user_id, project_id, grant_id, name, kind, mime, size_bytes, status, chunk_count)
     VALUES (?, ?, ?, ?, 'images', 'image/*', ?, 'ready', 0)`,
    [userId, projectId, grantId || null, name.slice(0, 255), totalBytes]
  );
  const sourceId = result.insertId;

  const dir = ownerDir(userId);
  const assets = [];
  for (let i = 0; i < images.length; i += 1) {
    const file = images[i];
    const ext = path.extname(decodeName(file.originalname)).toLowerCase();
    const filename = `ki-${sourceId}-${i + 1}${ext}`;
    const abs = path.join(dir, filename);
    fs.writeFileSync(abs, file.buffer);
    const caption = captionOf(file.originalname);
    const [r] = await db.query(
      'INSERT INTO kbit_knowledge_assets (user_id, source_id, path, name, mime, size_bytes, caption) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId, sourceId, abs, path.basename(decodeName(file.originalname)).slice(0, 255) || filename, IMAGE_MIME[ext], file.size || file.buffer.length, caption]
    );
    assets.push({ id: r.insertId, caption });
  }
  return { id: sourceId, count: assets.length };
}

module.exports = { ingestImages };
