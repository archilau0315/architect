/**
 * 方案册导出入口（E5）
 *
 * 两条通道同源：
 *   - PPTX：pptxgenjs 纯 JS 生成
 *   - HTML：单文件内联，可直接打开 / 打印
 * 老接口 buildPptx({title, slides}) 与 buildHtmlFile({title, html}) 原样保留。
 */
const { buildPptx, buildHtmlFile } = require('./legacy');
const { buildSpec } = require('./deckSource');
const { getTheme, DEFAULT_TEMPLATE } = require('./theme');
const { addBodyPages } = require('./pages');
const { addTracePages } = require('./trace');
const { renderDeck } = require('./htmlDeck');
const { saveBuffer, saveText } = require('../studioAssets');

/**
 * 生成方案册（PPTX + HTML 各一份）
 * @param {object} options
 * @param {object} options.deck      input.deck：模板、方向、对比、指标、溯源
 * @param {string} options.userId    任务归属用户（projectId 模式收图用）
 * @param {string} options.filename  PPTX 文件名
 * @param {string} options.title     兜底标题
 * @param {string} options.htmlFilename HTML 文件名
 */
async function buildDeck({ deck, userId, filename, title, htmlFilename } = {}) {
  const spec = await buildSpec(deck, { userId, title });
  if (spec.directions.length === 0) {
    const err = new Error('没有可用的效果图，先在项目里生成方案再出册');
    err.code = 'EMPTY_DECK';
    throw err;
  }

  const theme = getTheme(spec.templateKey || DEFAULT_TEMPLATE);
  const hasTrace = spec.tracePages > 0;

  let PptxGenJS;
  try {
    PptxGenJS = require('pptxgenjs');
  } catch {
    const err = new Error('PPT 导出组件未安装，请在服务器执行 npm install');
    err.code = 'EXPORT_UNAVAILABLE';
    throw err;
  }

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  // 附录起始页先算出页码，前文溯源角标才能指对位置
  const bodyPages = 1 + (spec.brief ? 1 : 0) + (spec.compare ? 1 : 0) + spec.directions.length + (spec.metrics.length > 0 ? 1 : 0);
  const traceStartPage = hasTrace ? bodyPages + 1 : 0;

  const used = addBodyPages(pptx, spec, theme, traceStartPage);
  const lastPage = addTracePages(pptx, spec, theme, used);

  const buffer = await pptx.write({ outputType: 'nodebuffer' });
  const pptxUrl = saveBuffer(Buffer.from(buffer), filename || `deck-${Date.now()}.pptx`);

  const { html } = renderDeck(spec, theme);
  const htmlUrl = saveText(html, htmlFilename || `deck-${Date.now()}.html`);

  return {
    url: pptxUrl,
    htmlUrl,
    slideCount: lastPage,
    bodyPages,
    tracePages: spec.tracePages,
    templateKey: theme.key,
    templateName: theme.name,
    pageCount: spec.pageCount,
    note: spec.note
  };
}

module.exports = { buildPptx, buildHtmlFile, buildDeck };
