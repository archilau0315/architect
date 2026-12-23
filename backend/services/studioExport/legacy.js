/**
 * 旧版导出（原 studioExport.js，行为保持不变）
 * 只服务 input.slides / input.html 的老调用方；新方案册走 buildDeck。
 */
const fs = require('fs');
const { saveBuffer, saveText } = require('../studioAssets');

const MAX_SLIDES = 30;

function normalizeSlides(input) {
  const slides = Array.isArray(input) ? input : [];
  return slides
    .map((slide) => ({
      title: String(slide?.title || '').slice(0, 200),
      bullets: (Array.isArray(slide?.bullets) ? slide.bullets : [])
        .map((item) => String(item || '').slice(0, 300))
        .filter(Boolean)
        .slice(0, 8)
    }))
    .filter((slide) => slide.title || slide.bullets.length > 0)
    .slice(0, MAX_SLIDES);
}

/**
 * 生成 PPTX
 * @returns {Promise<{url: string, slideCount: number}>}
 */
async function buildPptx({ title, slides, filename, imagePath, images = [], videos = [] }) {
  let PptxGenJS;
  try {
    PptxGenJS = require('pptxgenjs');
  } catch {
    const err = new Error('PPT 导出组件未安装，请在服务器执行 npm install');
    err.code = 'EXPORT_UNAVAILABLE';
    throw err;
  }

  const list = normalizeSlides(slides);
  if (list.length === 0) {
    const err = new Error('没有可用的幻灯片内容');
    err.code = 'EMPTY_SLIDES';
    throw err;
  }

  const deckTitle = String(title || '演示文稿').slice(0, 200);
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';

  const cover = pptx.addSlide();
  cover.background = { color: '0F172A' };
  if (imagePath && fs.existsSync(imagePath)) {
    cover.addImage({ path: imagePath, x: 5.1, y: 0.6, w: 4.2, h: 2.7, sizing: { type: 'contain', w: 4.2, h: 2.7 } });
  }

  cover.addText(deckTitle, {
    x: 0.6,
    y: 2.2,
    w: 8.8,
    h: 1.4,
    fontSize: 34,
    bold: true,
    color: 'FFFFFF'
  });
  cover.addText(`生成时间：${new Date().toLocaleString('zh-CN')}`, {
    x: 0.6,
    y: 3.6,
    w: 8.8,
    h: 0.4,
    fontSize: 12,
    color: '94A3B8'
  });

  (Array.isArray(images) ? images : []).slice(0, 8).forEach((imgPath, index) => {
    if (!fs.existsSync(imgPath)) return;
    const imgPage = pptx.addSlide();
    imgPage.background = { color: 'FFFFFF' };
    imgPage.addImage({ path: imgPath, x: 0.7, y: 0.5, w: 8.6, h: 4.6, sizing: { type: 'contain', w: 8.6, h: 4.6 } });
    imgPage.addText(`效果图 ${index + 1}`, { x: 0.7, y: 5.15, w: 8.6, h: 0.35, fontSize: 12, color: '64748B' });
  });

  (Array.isArray(videos) ? videos : []).slice(0, 4).forEach((videoPath, index) => {
    if (!fs.existsSync(videoPath)) return;
    const videoPage = pptx.addSlide();
    videoPage.background = { color: '000000' };
    videoPage.addText(`视频 ${index + 1}`, { x: 0.7, y: 0.3, w: 8.6, h: 0.35, fontSize: 12, color: 'FFFFFF' });
    try {
      videoPage.addMedia({ type: 'video', path: videoPath, x: 0.7, y: 0.7, w: 8.6, h: 4.8 });
    } catch {
      videoPage.addText('视频嵌入失败（请检查 mp4 编码）', { x: 0.7, y: 4.8, w: 8.6, h: 0.5, fontSize: 14, color: 'F87171' });
    }
  });

  list.forEach((slide, index) => {
    const page = pptx.addSlide();
    page.background = { color: 'FFFFFF' };
    page.addText(slide.title || `第 ${index + 1} 页`, {
      x: 0.5,
      y: 0.4,
      w: 9,
      h: 0.9,
      fontSize: 24,
      bold: true,
      color: '0F172A'
    });
    if (slide.bullets.length > 0) {
      page.addText(
        slide.bullets.map((text) => ({ text, options: { bullet: true, fontSize: 16, color: '334155' } })),
        { x: 0.7, y: 1.5, w: 8.6, h: 4.2, lineSpacing: 28 }
      );
    }
  });

  const buffer = await pptx.write({ outputType: 'nodebuffer' });
  const url = saveBuffer(Buffer.from(buffer), filename || `deck-${Date.now()}.pptx`);
  return { url, slideCount: list.length + 1 };
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 生成单文件 HTML（已是完整文档则原样保留） */
function buildHtmlFile({ title, html, filename }) {
  const content = String(html || '').trim();
  if (!content) {
    const err = new Error('HTML 内容为空');
    err.code = 'EMPTY_HTML';
    throw err;
  }

  const isDocument = /<html[\s>]/i.test(content);
  const document = isDocument
    ? content
    : `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title || '页面')}</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; padding: 48px 24px; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #0f172a; color: #e2e8f0; }
  main { max-width: 880px; margin: 0 auto; background: #111827; border: 1px solid #1f2937; border-radius: 16px; padding: 40px; }
  h1, h2, h3 { color: #f8fafc; line-height: 1.3; }
  p, li { line-height: 1.8; color: #cbd5e1; }
  img { max-width: 100%; border-radius: 10px; }
  a { color: #60a5fa; }
</style>
</head>
<body>
<main>
${content}
</main>
</body>
</html>`;

  const url = saveText(document, filename || `page-${Date.now()}.html`);
  return { url };
}

module.exports = { buildPptx, buildHtmlFile };
