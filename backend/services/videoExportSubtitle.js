/**
 * 字幕（SRT）上传与解析（P1-2 子模块）
 * 仅接受用户自行提供的 SRT 文本，24 小时后随导出任务清理。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EXPORT_ROOT } = require('./videoExportMonitor');

const SUB_DIR = path.join(EXPORT_ROOT, '_subs');
const MAX_SUBTITLE_BYTES = 512 * 1024;
// 中文字幕需要字体目录；部署时把 Noto Sans SC 放到 assets/fonts
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');

try {
  fs.mkdirSync(SUB_DIR, { recursive: true });
} catch (err) {
  console.error('[videoExportSubtitle] 创建目录失败:', err.message);
}

const ownerHash = (ownerKey) => crypto.createHash('sha256')
  .update(String(ownerKey || ''))
  .digest('hex')
  .slice(0, 16);

const cleanName = (name) => {
  const base = path.basename(String(name || 'subtitle.srt'));
  const safe = base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'subtitle.srt';
  return /\.srt$/i.test(safe) ? safe : `${safe}.srt`;
};

/** 保存 SRT 文本，返回 { id, name }；格式或大小不合法时抛出带 status 的错误 */
const saveSubtitle = ({ ownerKey, name, content }) => {
  const text = String(content || '').replace(/^\uFEFF/, '').trim();
  if (!text) {
    const err = new Error('请选择字幕文件 / Please choose an SRT file');
    err.status = 400;
    throw err;
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_SUBTITLE_BYTES) {
    const err = new Error('字幕文件不能超过 512KB / Subtitle must be under 512KB');
    err.status = 413;
    throw err;
  }
  if (!/-->/.test(text)) {
    const err = new Error('字幕格式不正确，请使用 SRT / Invalid SRT format');
    err.status = 400;
    throw err;
  }
  const hash = ownerHash(ownerKey);
  const id = crypto.randomBytes(16).toString('hex');
  const file = path.join(SUB_DIR, `${hash}_${id}.srt`);
  const metaFile = path.join(SUB_DIR, `${hash}_${id}.json`);
  const displayName = cleanName(name);
  fs.writeFileSync(file, text, 'utf8');
  fs.writeFileSync(metaFile, JSON.stringify({
    id, hash, file, name: displayName, size: Buffer.byteLength(text, 'utf8'), createdAt: Date.now()
  }), 'utf8');
  return { id, name: displayName };
};

/** 解析当前归属上传的字幕；不存在、已过期或不属于本人时返回 null */
const resolveSubtitle = (ownerKey, subtitleId) => {
  const id = String(subtitleId || '').trim();
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const hash = ownerHash(ownerKey);
  const metaFile = path.join(SUB_DIR, `${hash}_${id}.json`);
  if (!fs.existsSync(metaFile)) return null;
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch {
    return null;
  }
  if (!meta || meta.hash !== hash || !meta.file) return null;
  if (path.dirname(meta.file) !== SUB_DIR || !fs.existsSync(meta.file)) return null;
  return { id, name: meta.name || 'subtitle.srt', path: meta.file };
};

/** libass 样式：底部居中、白字黑边；字体目录存在时才指定 */
const buildSubtitleFilter = (subtitlePath) => {
  const style = "FontName=Noto Sans SC,FontSize=20,PrimaryColour=&H00FFFFFF,"
    + 'OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV=24';
  const fontPart = fs.existsSync(FONT_DIR) ? `:fontsdir=${FONT_DIR}` : '';
  return `subtitles=${subtitlePath}${fontPart}:force_style='${style}'`;
};

/** 清理 24 小时前的字幕 */
const cleanupSubtitles = () => {
  const maxAge = 24 * 60 * 60 * 1000;
  const now = Date.now();
  let names = [];
  try {
    names = fs.readdirSync(SUB_DIR);
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(SUB_DIR, name);
    try {
      if (now - fs.statSync(file).mtimeMs > maxAge) fs.rmSync(file, { force: true });
    } catch {
      /* 单个文件清理失败不影响其余文件 */
    }
  }
};

module.exports = {
  SUB_DIR,
  MAX_SUBTITLE_BYTES,
  saveSubtitle,
  resolveSubtitle,
  buildSubtitleFilter,
  cleanupSubtitles
};
