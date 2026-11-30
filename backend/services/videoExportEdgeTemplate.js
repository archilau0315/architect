/**
 * 片头 / 片尾模板生成（P1-2 子模块）
 * 用户选择内置模板并填写标题，服务端用 FFmpeg 生成标题卡；
 * 产物与上传的片头片尾等价（同一 _edges 目录，24 小时随任务清理）。
 *
 * 说明：宝塔 FFmpeg 6.1 静态版不含 drawtext 滤镜，这里复用 libass 字幕链路渲染文字。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { EXPORT_ROOT } = require('./videoExportMonitor');
const { EDGE_DIR } = require('./videoExportEdge');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const DURATION = 3;
const WIDTH = 1280;
const HEIGHT = 720;

// 服务器 ffmpeg 装在宝塔目录，不在 PM2 的 PATH 中（与 videoExportJobService 保持一致）
const BIN_CANDIDATES = [
  process.env.FFMPEG_DIR,
  '/www/server/ffmpeg/ffmpeg-6.1',
  '/usr/local/ffmpeg/bin',
  '/usr/bin'
].filter(Boolean);

const resolveFfmpeg = () => {
  for (const dir of BIN_CANDIDATES) {
    const file = path.join(dir, 'ffmpeg');
    if (fs.existsSync(file)) return file;
  }
  return 'ffmpeg';
};

const FFMPEG = resolveFfmpeg();

/** 三款内置模板：背景色 + 标题/副标题颜色（ASS 为 BGR 顺序） */
const TEMPLATES = {
  gold: { label: '黑金', bg: '0x0D0F12', titleColor: '&H5BB4D9&', subtitleColor: '&HC9C3B6&' },
  blue: { label: '商务蓝', bg: '0x0B1F3A', titleColor: '&HFFFFFF&', subtitleColor: '&HE4C4A9&' },
  paper: { label: '米白', bg: '0xF4F1EA', titleColor: '&H37291F&', subtitleColor: '&H72645B&' }
};

const ownerHash = (ownerKey) => crypto.createHash('sha256')
  .update(String(ownerKey || ''))
  .digest('hex')
  .slice(0, 16);

const cleanText = (value, maxLength, label) => {
  const raw = String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!raw) {
    const err = new Error(`请填写${label} / Please enter ${label}`);
    err.status = 400;
    throw err;
  }
  const chars = Array.from(raw);
  if (chars.length > maxLength) {
    const err = new Error(`${label}不能超过 ${maxLength} 个字 / Max ${maxLength} characters`);
    err.status = 400;
    throw err;
  }
  return raw;
};

/** ASS 文本中的花括号与反斜杠需要转义，避免注入样式标签 */
const escapeAss = (text) => text
  .replace(/\\/g, '\\\\')
  .replace(/\{/g, '\\{')
  .replace(/\}/g, '\\}');

const buildAss = ({ title, subtitle, template }) => {
  const titleText = escapeAss(title);
  const subtitleText = subtitle ? escapeAss(subtitle) : '';
  const titlePos = subtitleText ? 320 : 350;
  const events = [
    `Dialogue: 0,0:00:00.00,0:00:0${DURATION}.00,Default,,0,0,0,,`
      + `{\\an5\\pos(${WIDTH / 2},${titlePos})\\fs64\\b1\\c${template.titleColor}}${titleText}`
  ];
  if (subtitleText) {
    events.push(
      `Dialogue: 0,0:00:00.00,0:00:0${DURATION}.00,Default,,0,0,0,,`
        + `{\\an5\\pos(${WIDTH / 2},410)\\fs30\\b0\\c${template.subtitleColor}}${subtitleText}`
    );
  }
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${WIDTH}`,
    `PlayResY: ${HEIGHT}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour,'
      + ' Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline,'
      + ' Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Noto Sans SC,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,'
      + '0,0,0,0,100,100,0,0,1,2,0,5,10,10,10,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    ''
  ].join('\n');
};

const removeFiles = (files) => {
  files.forEach((file) => {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* 清理失败不影响返回结果 */
    }
  });
};

/** 生成模板片头/片尾，返回 { id, name, size }，与 uploadEdge 返回结构一致 */
const createEdgeFromTemplate = async ({ ownerKey, templateId, title, subtitle }) => {
  const template = TEMPLATES[String(templateId || '').trim()];
  if (!template) {
    const err = new Error('未知模板 / Unknown template');
    err.status = 400;
    throw err;
  }
  const safeTitle = cleanText(title, 20, '标题 / title');
  const rawSubtitle = String(subtitle || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (Array.from(rawSubtitle).length > 30) {
    const err = new Error('副标题不能超过 30 个字 / Max 30 characters');
    err.status = 400;
    throw err;
  }

  const hash = ownerHash(ownerKey);
  const id = crypto.randomBytes(16).toString('hex');
  const assFile = path.join(EDGE_DIR, `${hash}_${id}.ass`);
  const outFile = path.join(EDGE_DIR, `${hash}_${id}.mp4`);
  const metaFile = path.join(EDGE_DIR, `${hash}_${id}.json`);

  fs.writeFileSync(assFile, buildAss({ title: safeTitle, subtitle: rawSubtitle, template }), 'utf8');

  const fontPart = fs.existsSync(FONT_DIR) ? `:fontsdir=${FONT_DIR}` : '';
  const filter = `subtitles=${assFile}${fontPart}:force_style='FontName=Noto Sans SC,`
    + `BorderStyle=1,Outline=2,Shadow=0',fade=t=in:st=0:d=0.4,fade=t=out:st=2.6:d=0.4`;
  const args = [
    '-y',
    '-f', 'lavfi', '-i', `color=c=${template.bg}:s=${WIDTH}x${HEIGHT}:d=${DURATION}:r=30`,
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-t', String(DURATION),
    '-vf', filter,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-shortest',
    outFile
  ];

  await new Promise((resolve, reject) => {
    execFile(FFMPEG, args, { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (!error) return resolve();
      removeFiles([assFile, outFile, metaFile]);
      const err = new Error('模板生成失败，请重试 / Template generation failed');
      err.status = 500;
      err.detail = String(stderr || error.message || '').slice(-300);
      console.error('[videoExportEdgeTemplate] 生成失败:', err.detail);
      reject(err);
    });
  });

  const size = fs.statSync(outFile).size;
  const name = `${template.label}片头 · ${safeTitle}`.slice(0, 80);
  fs.writeFileSync(metaFile, JSON.stringify({
    id, hash, file: outFile, name, size, template: String(templateId), createdAt: Date.now()
  }), 'utf8');
  return { id, name, size };
};

module.exports = {
  TEMPLATES,
  DURATION,
  createEdgeFromTemplate
};
