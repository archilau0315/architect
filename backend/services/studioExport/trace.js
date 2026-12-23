/**
 * 溯源（E5）
 *
 * 职责：把"这张图是怎么来的"整理成可读条目，并渲染成册子附录页 / HTML 折叠块。
 * 内容：模型、参数、参考资产、技能、是否蒙版、提示词。竞品普遍没有这一页。
 */
const { css } = require('./theme');

const PROMPT_LIMIT = 160;

function traceLines(trace) {
  const lines = [];
  const model = [trace.providerKey, trace.model].filter(Boolean).join(' / ');
  if (model) lines.push(`模型：${model}`);
  const params = [];
  if (trace.size) params.push(`尺寸 ${trace.size}`);
  if (trace.controlStrength != null) params.push(`控制强度 ${trace.controlStrength}/100`);
  if (trace.masked) params.push('真蒙版局部重绘');
  if (params.length > 0) lines.push(`参数：${params.join(' · ')}`);
  if (trace.references.length > 0) {
    lines.push(`参考资产：${trace.references.map((item) => `${item.role || '参考'}·${item.label || item.delivery || ''}`).join('；')}`);
  }
  if (trace.skills.length > 0) lines.push(`技能：${trace.skills.join('、')}`);
  if (trace.designLanguage && trace.designLanguage.name) {
    const chain = Array.isArray(trace.designLanguage.chain) ? trace.designLanguage.chain.map((item) => item.name).filter(Boolean) : [];
    lines.push(`设计语言：${trace.designLanguage.name}${chain.length > 1 ? `（继承：${chain.join(' → ')}）` : ''}`);
  }
  if (trace.prompt) lines.push(`提示词：${String(trace.prompt).replace(/\s+/g, ' ').slice(0, PROMPT_LIMIT)}`);
  return lines;
}

/** 附录页：每页 4 条，左上到右下 */
function addTracePages(pptx, spec, theme, startPageNo) {
  const entries = spec.directions.filter((item) => item.trace && (item.trace.model || item.trace.prompt));
  if (entries.length === 0) return startPageNo;

  const margin = theme.margin;
  const colW = (10 - margin * 2 - 0.35) / 2;
  const rowH = 2.05;
  let pageNo = startPageNo;

  for (let start = 0; start < entries.length; start += 4) {
    const page = pptx.addSlide();
    page.background = { color: theme.background };
    page.addText('附录 · 溯源', {
      x: margin, y: 0.28, w: 6, h: 0.5,
      fontSize: theme.key === 'A' ? 22 : 18, bold: true, color: theme.ink
    });
    page.addShape('line', { x: margin, y: 0.82, w: 10 - margin * 2, h: 0, line: { color: theme.rule, width: 1 } });

    entries.slice(start, start + 4).forEach((entry, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = margin + col * (colW + 0.35);
      const y = 0.95 + row * (rowH + 0.12);
      page.addText(`${start + index + 1}. ${entry.title}`, {
        x, y, w: colW, h: 0.3, fontSize: 11, bold: true, color: theme.ink
      });
      page.addText(traceLines(entry.trace).join('\n'), {
        x, y: y + 0.3, w: colW, h: rowH - 0.3,
        fontSize: 7.5, color: theme.muted, lineSpacing: 10, valign: 'top'
      });
    });

    pageNo += 1;
    page.addText(`P${pageNo}`, {
      x: 9.2, y: 5.2, w: 0.6, h: 0.25, fontSize: 9, color: theme.muted, align: 'right'
    });
  }
  return pageNo;
}

/** HTML 附录：每条一个可展开的折叠块 */
function traceHtml(spec, theme) {
  const entries = spec.directions.filter((item) => item.trace && (item.trace.model || item.trace.prompt));
  if (entries.length === 0) return '';
  const blocks = entries.map((entry, index) => {
    const lines = traceLines(entry.trace).map((line) => `<li>${escapeHtml(line)}</li>`).join('');
    return `<details class="trace">
  <summary>${index + 1}. ${escapeHtml(entry.title)} · ${escapeHtml(entry.trace.model || '溯源')}</summary>
  <ul>${lines}</ul>
</details>`;
  }).join('\n');

  return `<section class="page appendix">
  <h2>附录 · 溯源</h2>
  <p class="note">每张图的模型、参数、参考资产、技能与提示词；点击标题展开。</p>
  ${blocks}
  <p class="note" style="color:${css(theme.muted)}">${escapeHtml(spec.note)}</p>
</section>`;
}

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = { traceLines, addTracePages, traceHtml, escapeHtml };
