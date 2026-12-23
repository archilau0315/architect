/**
 * 方案册单文件 HTML（E5）
 *
 * 一份文件带走全部内容：内联样式、无外部依赖、可直接双击打开或打印成 PDF。
 * 溯源角标做成可点击的折叠块（HTML 不需要跳外链就能展开完整生成档案）。
 */
const { css } = require('./theme');
const { traceHtml, escapeHtml } = require('./trace');
const { localImage } = require('./pages');

function coverHtml(spec, theme) {
  const hero = spec.directions.map(localImage).find(Boolean) || (spec.directions[0] && spec.directions[0].imageUrl) || '';
  return `<section class="page cover ${theme.key === 'A' ? 'dark' : ''}"${hero ? ` style="--hero:url('${escapeHtml(hero)}')"` : ''}>
  <div class="cover-meta">${escapeHtml([spec.company, spec.date].filter(Boolean).join(' · '))}</div>
  <h1>${escapeHtml(spec.title)}</h1>
  ${spec.subtitle ? `<p class="sub">${escapeHtml(spec.subtitle)}</p>` : ''}
  <div class="cover-foot">${escapeHtml(spec.templateName)} · 共 ${spec.pageCount} 页</div>
</section>`;
}

function briefHtml(spec) {
  const list = (items) => items.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
  return `<section class="page">
  <h2>设计条件</h2>
  <div class="cols">
    ${spec.brief.conditions.length ? `<div><h3>已知条件</h3><ul>${list(spec.brief.conditions)}</ul></div>` : ''}
    ${spec.brief.assumptions.length ? `<div><h3>假设与待确认</h3><ul class="muted">${list(spec.brief.assumptions)}</ul></div>` : ''}
  </div>
</section>`;
}

function compareHtml(spec) {
  const cards = spec.compare.map((item) => `<figure>
    <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.caption)}" />
    <figcaption>${escapeHtml(item.caption)}${item.diff
      ? `<span class="diff">像素差 ${item.diff.pixelDiff}% · 结构 ${item.diff.structureScore == null ? '—' : item.diff.structureScore}%</span>`
      : ''}</figcaption>
  </figure>`).join('\n');
  return `<section class="page">
  <h2>方向对比</h2>
  <div class="compare cols-${Math.min(spec.compare.length, 4)}">${cards}</div>
  <p class="note">视觉差异度为方案方向参考值，非几何精度，不可用于工程校核。</p>
</section>`;
}

function directionHtml(spec) {
  return spec.directions.map((item, index) => {
    const anchor = String(item.trace.jobId || `d${index}`);
    const traceLink = item.trace && (item.trace.model || item.trace.prompt)
      ? `<a class="badge" href="#trace-${escapeHtml(anchor)}">溯源</a>`
      : '';
    return `<section class="page direction" id="trace-${escapeHtml(anchor)}">
  <div class="text">
    <h2>${escapeHtml(item.title)}</h2>
    <p class="caption">${escapeHtml(item.caption || '')}</p>
    <p class="material">${escapeHtml(item.material || '')}</p>
  </div>
  <figure><img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" />${traceLink}</figure>
</section>`;
  }).join('\n');
}

function metricsHtml(spec) {
  const rows = spec.metrics.map((item) => `<tr>
    <th>${escapeHtml(item.label)}</th>
    <td class="value">${escapeHtml(item.value)}</td>
    <td class="muted">${escapeHtml(item.note)}</td>
  </tr>`).join('');
  return `<section class="page">
  <h2>技术指标</h2>
  <table>${rows}</table>
</section>`;
}

function styleBlock(theme) {
  return `:root{--bg:${css(theme.background)};--ink:${css(theme.ink)};--accent:${css(theme.accent)};--muted:${css(theme.muted)};--rule:${css(theme.rule)};}
*{box-sizing:border-box}
body{margin:0;background:${css(theme.background)};color:${css(theme.ink)};font-family:"Source Han Sans SC","PingFang SC","Microsoft YaHei",Inter,sans-serif;line-height:1.65}
.page{position:relative;max-width:1120px;margin:0 auto;padding:56px 64px;min-height:630px;border-bottom:1px solid var(--rule)}
.page:last-child{border-bottom:0}
h1{font-size:${theme.key === 'A' ? 64 : 40}px;line-height:1.15;margin:0 0 12px;letter-spacing:-.01em}
h2{font-size:${theme.key === 'A' ? 32 : 24}px;margin:0 0 20px;padding-bottom:12px;border-bottom:1px solid var(--rule)}
h3{font-size:14px;color:var(--accent);margin:0 0 8px}
p{margin:0 0 12px}
ul{margin:0;padding-left:18px}
li{margin:6px 0}
.muted,.note{color:var(--muted)}
.note{font-size:12px;margin-top:16px}
.cover{display:flex;flex-direction:column;justify-content:flex-end;background-image:linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(0,0,0,.55)),var(--hero,none);background-size:cover;background-position:center}
.cover.dark{color:#fff}
.cover-meta{position:absolute;top:48px;right:64px;font-size:12px;color:var(--muted);text-align:right}
.cover .sub{font-size:18px;color:var(--muted)}
.cover-foot{font-size:11px;color:var(--muted);margin-top:8px}
.cols{display:grid;grid-template-columns:${theme.key === 'A' ? '1fr' : '1fr 1fr'};gap:40px}
.compare{display:grid;gap:18px;grid-template-columns:repeat(2,1fr)}
.compare.cols-3{grid-template-columns:repeat(3,1fr)}
.compare.cols-4{grid-template-columns:repeat(2,1fr)}
.compare figure{margin:0}
.compare img,.direction img{width:100%;display:block;object-fit:cover;border-radius:2px}
.diff{display:block;font-size:11px;color:var(--accent);margin-top:4px}
.direction{display:grid;grid-template-columns:${theme.key === 'A' ? '1fr' : '38% 1fr'};gap:32px;align-items:start}
.direction .text{order:${theme.key === 'A' ? 2 : 1}}
.direction figure{position:relative;order:${theme.key === 'A' ? 1 : 2};margin:0}
.direction h2{border-bottom:0;padding-bottom:0}
.caption{font-size:15px}
.material{font-size:13px}
.badge{position:absolute;right:8px;bottom:8px;background:var(--accent);color:${theme.key === 'A' ? '#0A0A0A' : '#fff'};font-size:10px;padding:2px 8px;text-decoration:none;border-radius:2px}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--rule);font-size:13px;font-weight:400}
th{color:var(--muted);width:28%}
td.value{font-size:18px;font-weight:700;color:var(--accent)}
.appendix details{border-bottom:1px solid var(--rule);padding:10px 0}
.appendix summary{cursor:pointer;font-size:14px}
.appendix ul{font-size:12px;color:var(--muted)}
@media print{body{background:#fff}.page{page-break-after:always;min-height:auto;border:0}}
@media (max-width:720px){.page{padding:32px 20px}.compare,.compare.cols-3,.compare.cols-4{grid-template-columns:1fr}.direction{grid-template-columns:1fr}.cols{grid-template-columns:1fr}}`;
}

/**
 * 渲染整本册子
 * @returns {{html:string, pageCount:number}}
 */
function renderDeck(spec, theme) {
  const parts = [coverHtml(spec, theme)];
  if (spec.brief) parts.push(briefHtml(spec));
  if (spec.compare) parts.push(compareHtml(spec));
  parts.push(directionHtml(spec));
  if (spec.metrics.length > 0) parts.push(metricsHtml(spec));
  const appendix = traceHtml(spec, theme);
  if (appendix) parts.push(appendix);

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(spec.title)}</title>
<style>${styleBlock(theme)}</style>
</head>
<body>
${parts.filter(Boolean).join('\n')}
</body>
</html>`;
  return { html, pageCount: spec.pageCount };
}

module.exports = { renderDeck };
