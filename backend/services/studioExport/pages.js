/**
 * 方案册页面渲染（E5）
 *
 * 页面顺序：封面 → 设计条件 → 方向对比 → 单方向深化 → 技术指标 → 附录溯源
 * 两套模板只用 theme 里的令牌控制颜色与字号，版式骨架一致。
 * 图片一律用本地产物文件；拿不到本地文件的跳过图片并留说明，不让导出崩。
 */
const fs = require('fs');
const { css } = require('./theme');

function localImage(item) {
  return item && item.localPath && fs.existsSync(item.localPath) ? item.localPath : null;
}

function pageNo(slide, no, theme) {
  slide.addText(`P${no}`, {
    x: 9.2, y: 5.2, w: 0.6, h: 0.25,
    fontSize: 9, color: theme.muted, align: 'right'
  });
}

function rule(slide, theme, y, x) {
  slide.addShape('line', {
    x: x == null ? theme.margin : x,
    y,
    w: 10 - theme.margin * 2,
    h: 0,
    line: { color: theme.rule, width: 1 }
  });
}

/** 封面：A 满版图压角标题，B 左上标题 + 细线 */
function addCover(pptx, spec, theme) {
  const slide = pptx.addSlide();
  slide.background = { color: theme.background };
  const hero = spec.directions.map(localImage).find(Boolean) || null;

  if (theme.key === 'A') {
    if (hero) {
      slide.addImage({ path: hero, x: 0, y: 0, w: 10, h: 5.63, sizing: { type: 'cover', w: 10, h: 5.63 } });
      slide.addShape('rect', { x: 0, y: 0, w: 10, h: 5.63, fill: { color: '000000', transparency: 45 }, line: { color: '000000', transparency: 100 } });
    }
    slide.addText(spec.title, {
      x: 0.56, y: 3.05, w: 7.4, h: 1.3,
      fontSize: theme.titleSize, bold: true, color: theme.ink
    });
    if (spec.subtitle) {
      slide.addText(spec.subtitle, { x: 0.56, y: 4.3, w: 7.4, h: 0.4, fontSize: theme.subSize, color: theme.muted });
    }
    slide.addText([spec.company || '', spec.date, `${spec.pageCount} 页`].filter(Boolean).join('\n'), {
      x: 8.1, y: 0.5, w: 1.4, h: 0.9, fontSize: 9, color: theme.muted, align: 'right', lineSpacing: 12
    });
  } else {
    slide.addText(spec.title, {
      x: theme.margin, y: 1.6, w: 6.6, h: 1.1,
      fontSize: theme.titleSize, bold: true, color: theme.ink
    });
    if (spec.subtitle) {
      slide.addText(spec.subtitle, { x: theme.margin, y: 2.7, w: 6.6, h: 0.4, fontSize: theme.subSize, color: theme.muted });
    }
    rule(slide, theme, 3.3);
    slide.addText([spec.company, spec.date].filter(Boolean).join('  ·  '), {
      x: theme.margin, y: 3.45, w: 6, h: 0.3, fontSize: 10, color: theme.muted
    });
    if (hero) {
      slide.addImage({ path: hero, x: 7.1, y: 1.5, w: 2.3, h: 2.3, sizing: { type: 'cover', w: 2.3, h: 2.3 } });
    }
  }
  return 1;
}

/** 设计条件 */
function addBrief(pptx, spec, theme, no) {
  const slide = pptx.addSlide();
  slide.background = { color: theme.background };
  slide.addText('设计条件', { x: theme.margin, y: 0.35, w: 6, h: 0.5, fontSize: theme.titleSize * 0.6, bold: true, color: theme.ink });
  rule(slide, theme, 0.95);

  const colW = (10 - theme.margin * 2 - 0.4) / 2;
  const conditions = spec.brief.conditions.map((line) => ({ text: line, options: { bullet: true, fontSize: theme.bodySize, color: theme.ink } }));
  if (conditions.length > 0) {
    slide.addText('已知条件', { x: theme.margin, y: 1.15, w: colW, h: 0.3, fontSize: 11, color: theme.accent, bold: true });
    slide.addText(conditions, { x: theme.margin, y: 1.5, w: colW, h: 3.4, lineSpacing: 20, valign: 'top' });
  }
  const assumptions = spec.brief.assumptions.map((line) => ({ text: line, options: { bullet: true, fontSize: theme.bodySize, color: theme.muted } }));
  if (assumptions.length > 0) {
    slide.addText('假设与待确认', { x: theme.margin + colW + 0.4, y: 1.15, w: colW, h: 0.3, fontSize: 11, color: theme.accent, bold: true });
    slide.addText(assumptions, { x: theme.margin + colW + 0.4, y: 1.5, w: colW, h: 3.4, lineSpacing: 20, valign: 'top' });
  }
  pageNo(slide, no, theme);
  return no;
}

/** 方向对比：2-4 张并排 + 图注 + 视觉差异度 */
function addCompare(pptx, spec, theme, no) {
  const items = spec.compare;
  const slide = pptx.addSlide();
  slide.background = { color: theme.background };
  slide.addText('方向对比', { x: theme.margin, y: 0.35, w: 6, h: 0.5, fontSize: theme.titleSize * 0.6, bold: true, color: theme.ink });
  rule(slide, theme, 0.95);

  const cols = items.length >= 4 ? 2 : items.length;
  const rows = items.length >= 4 ? 2 : 1;
  const gap = 0.25;
  const cellW = (10 - theme.margin * 2 - gap * (cols - 1)) / cols;
  const cellH = rows === 2 ? 1.95 : 3.3;
  const imgH = cellH - 0.55;

  items.forEach((item, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = theme.margin + col * (cellW + gap);
    const y = 1.15 + row * (cellH + 0.2);
    const path = localImage(item);
    if (path) {
      slide.addImage({ path, x, y, w: cellW, h: imgH, sizing: { type: 'cover', w: cellW, h: imgH } });
    } else {
      slide.addText('图片未落本地，无法嵌入', {
        x, y, w: cellW, h: imgH, fontSize: 9, color: theme.muted, align: 'center', valign: 'middle'
      });
    }
    const diffText = item.diff
      ? `视觉差异度 像素差 ${item.diff.pixelDiff}% · 结构相似 ${item.diff.structureScore == null ? '—' : item.diff.structureScore}%`
      : '';
    slide.addText([item.caption, diffText].filter(Boolean).join('\n'), {
      x, y: y + imgH + 0.04, w: cellW, h: 0.5,
      fontSize: theme.captionSize, color: theme.muted, lineSpacing: 11
    });
  });

  slide.addText('视觉差异度为方案方向参考值，非几何精度，不可用于工程校核', {
    x: theme.margin, y: 5.15, w: 8.2, h: 0.25, fontSize: 7.5, color: theme.muted
  });
  pageNo(slide, no, theme);
  return no;
}

/** 单方向深化：效果图 + 标题 + 图注 + 材料说明 + 溯源角标位置 */
function addDirection(pptx, spec, theme, item, no, traceStartPage) {
  const slide = pptx.addSlide();
  slide.background = { color: theme.background };
  const path = localImage(item);

  if (theme.key === 'A') {
    if (path) {
      slide.addImage({ path, x: 0, y: 0, w: 10, h: 5.63, sizing: { type: 'cover', w: 10, h: 5.63 } });
      slide.addShape('rect', { x: 0, y: 4.1, w: 10, h: 1.53, fill: { color: '000000', transparency: 35 }, line: { color: '000000', transparency: 100 } });
    }
    slide.addText(item.title, { x: 0.56, y: 4.2, w: 8.2, h: 0.45, fontSize: 22, bold: true, color: theme.ink });
    slide.addText([item.caption, item.material].filter(Boolean).join('　'), {
      x: 0.56, y: 4.68, w: 8.2, h: 0.4, fontSize: 10, color: theme.muted
    });
  } else {
    if (path) {
      slide.addImage({ path, x: 4.5, y: 0.8, w: 4.9, h: 3.9, sizing: { type: 'cover', w: 4.9, h: 3.9 } });
    }
    slide.addText(item.title, { x: theme.margin, y: 0.8, w: 3.5, h: 0.9, fontSize: 22, bold: true, color: theme.ink });
    rule(slide, theme, 1.75, theme.margin);
    slide.addText(item.caption || '—', { x: theme.margin, y: 1.9, w: 3.5, h: 1.6, fontSize: theme.bodySize, color: theme.muted, lineSpacing: 19, valign: 'top' });
    slide.addText(item.material || '', { x: theme.margin, y: 3.55, w: 3.5, h: 1.3, fontSize: theme.bodySize, color: theme.ink, lineSpacing: 19, valign: 'top' });
  }

  // 溯源角标：指向附录页码，不是假链接
  if (traceStartPage && item.trace && (item.trace.model || item.trace.prompt)) {
    slide.addText(`溯源 P${traceStartPage}`, {
      x: 8.9, y: 5.2, w: 0.7, h: 0.25, fontSize: 8, color: theme.accent, align: 'right'
    });
  } else {
    pageNo(slide, no, theme);
  }
  return no;
}

/** 技术指标 */
function addMetrics(pptx, spec, theme, no) {
  const slide = pptx.addSlide();
  slide.background = { color: theme.background };
  slide.addText('技术指标', { x: theme.margin, y: 0.35, w: 6, h: 0.5, fontSize: theme.titleSize * 0.6, bold: true, color: theme.ink });
  rule(slide, theme, 0.95);

  const rows = spec.metrics.map((item) => [
    { text: item.label, options: { fontSize: 10, color: theme.muted } },
    { text: item.value, options: { fontSize: 16, bold: true, color: theme.accent } },
    { text: item.note, options: { fontSize: 9, color: theme.muted } }
  ]);
  slide.addTable(rows, {
    x: theme.margin,
    y: 1.2,
    w: 10 - theme.margin * 2,
    rowH: 0.36,
    border: { type: 'solid', color: theme.rule, pt: 0.5 },
    fontSize: 10,
    color: theme.ink,
    valign: 'middle'
  });
  pageNo(slide, no, theme);
  return no;
}

/** 依次渲染正文页，返回已用页数（不含附录） */
function addBodyPages(pptx, spec, theme, traceStartPage) {
  let no = addCover(pptx, spec, theme);
  const pages = [spec.brief ? 'brief' : null, spec.compare ? 'compare' : null]
    .filter(Boolean);
  // 保持骨架顺序：设计条件 → 方向对比
  if (pages.includes('brief')) { no += 1; addBrief(pptx, spec, theme, no); }
  if (pages.includes('compare')) { no += 1; addCompare(pptx, spec, theme, no); }
  for (const item of spec.directions) {
    no += 1;
    addDirection(pptx, spec, theme, item, no, traceStartPage);
  }
  if (spec.metrics.length > 0) { no += 1; addMetrics(pptx, spec, theme, no); }
  return no;
}

module.exports = { addBodyPages, localImage, css };
