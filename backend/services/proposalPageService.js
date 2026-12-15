/**
 * HTML 提案页：单文件、含总图 SVG、面积表与要点
 * 供 item.kind === 'page' 使用，不调用模型
 */
const { getProgram } = require('./areaProgramService');
const { buildSiteSvg } = require('./siteDiagramService');
const { buildAllDrawings } = require('./drawingService');
const { computeBudget } = require('./budgetService');
const { SHOTS } = require('./storyboardService');

function esc(text) {
  return String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function buildProposalPage({ total = 350, site = '', params = {} } = {}) {
  const program = getProgram(total, params);
  const all = [...program.floor1, ...program.floor2];
  const bedrooms = all.filter((i) => /主卧|次卧/.test(i.name)).length;
  const bathrooms = all.filter((i) => /卫/.test(i.name)).length;
  const datum = params.datum != null ? params.datum : '—';
  const levelDrop = params.levelDrop != null ? params.levelDrop : '—';
  const lotW = params.lotW || 40;
  const lotH = params.lotH || 27.6;
  const svg = buildSiteSvg({
    name: '项目总图',
    lotW,
    lotH,
    total,
    floors: program.floors,
    cars: program.cars,
    datum,
    levelDrop
  });
  const drawings = buildAllDrawings({ total, params });
  const planSvgs = Object.entries(drawings.svgs)
    .filter(([key]) => key !== 'section' && key !== 'elevation')
    .map(([key, svg]) => `<h3>${key === 'floor1' ? '一层平面' : '二层平面'}（示意）</h3><div class="diagram">${svg}</div>`)
    .join('\n');
  const sectionSvgHtml = `<h3>剖面（示意）</h3><div class="diagram">${drawings.svgs.section}</div>`;
  const elevationSvgHtml = `<h3>立面（示意）</h3><div class="diagram">${drawings.svgs.elevation}</div>`;
  const mediaHtml = (params.media || []).map((item) => {
    const isVideo = item.operation === 'video' || /\.(mp4|webm|mov)(\?|$)/i.test(String(item.url));
    const isAudio = item.operation === 'audio' || /\.(wav|mp3|m4a|ogg)(\?|$)/i.test(String(item.url));
    const body = isAudio
      ? `<audio controls src="${esc(item.url)}" style="width:100%"></audio>`
      : isVideo
      ? `<video controls src="${esc(item.url)}" style="max-width:100%;border:1px solid var(--line);border-radius:10px"></video>`
      : `<img src="${esc(item.url)}" alt="效果图" style="max-width:100%;border:1px solid var(--line);border-radius:10px" />`;
    return `<figure style="margin:0 0 16px">${body}<figcaption class="muted">${esc(item.operation || '')}：${esc(String(item.prompt || '').slice(0, 120))}</figcaption></figure>`;
  }).join('\n');
  const sketchHtml = (params.sketches || []).map((sketch) => `<figure style="margin:0 0 16px"><img src="${esc(sketch.url)}" alt="${esc(sketch.name)}" style="max-width:100%;border:1px solid var(--line);border-radius:10px" /><figcaption class="muted">${esc(sketch.name)}：${esc(sketch.visionText || sketch.note || '')}</figcaption></figure>`).join('\n');
  const rows = [
    ...program.floor1.map((item) => [item.name, item.area]),
    ['一层小计', program.ground],
    ...(program.floor2.length ? [
      ...program.floor2.map((item) => [item.name, item.area]),
      ['二层小计', program.upper]
    ] : [])
  ];
  const budgetRows = computeBudget({ total });
  const storyboardHtml = `<table>
    <thead><tr><th>镜头</th><th>场景</th><th>镜头</th><th>机位</th><th>运镜</th><th>时长</th></tr></thead>
    <tbody>
      ${SHOTS.map((shot) => `<tr><td>${shot.no}</td><td>${esc(shot.scene)}</td><td>${shot.lens}</td><td>${esc(shot.height)}</td><td>${esc(shot.movement)}</td><td>${shot.seconds}s</td></tr>`).join('\n      ')}
    </tbody>
  </table>`;
  const budgetHtml = `<table>
    <thead><tr><th>档位</th><th>单方（元/㎡）</th><th>合计（万元）</th><th>土建</th><th>装修</th><th>机电</th><th>景观</th></tr></thead>
    <tbody>
      ${budgetRows.map((row) => `<tr><td>${esc(row.label)}</td><td>${row.price}</td><td>${(row.sum / 10000).toFixed(1)}</td>${row.breakdown.map((part) => `<td>${(part.amount / 10000).toFixed(1)}万</td>`).join('')}</tr>`).join('\n      ')}
    </tbody>
  </table>`;
  const siteText = String(site || '').replace(/\s+/g, ' ').slice(0, 260);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>独立住宅方案提案 · ${esc(params.name || '项目')}</title>
<style>
  :root { --ink:#1c1c1c; --muted:#6b6b6b; --line:#e3ded4; --paper:#f7f5f0; --accent:#8a6a45; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; line-height:1.6; }
  main { max-width:1040px; margin:0 auto; padding:56px 28px 80px; }
  h1 { font-size:36px; margin:0 0 8px; letter-spacing:.5px; }
  h2 { font-size:20px; margin:48px 0 12px; border-bottom:1px solid var(--line); padding-bottom:8px; }
  p { color:#333; }
  .muted { color:var(--muted); font-size:14px; }
  .stats { display:flex; gap:24px; flex-wrap:wrap; margin:24px 0 8px; }
  .stat { background:#fff; border:1px solid var(--line); border-radius:12px; padding:14px 18px; min-width:120px; }
  .stat strong { display:block; font-size:24px; }
  .diagram { background:#fff; border:1px solid var(--line); border-radius:12px; padding:12px; overflow:hidden; }
  .diagram svg { width:100%; height:auto; display:block; }
  table { width:100%; border-collapse:collapse; background:#fff; border:1px solid var(--line); font-size:14px; }
  th, td { padding:8px 12px; border-bottom:1px solid var(--line); text-align:left; }
  th { background:#f1ede4; }
  td:last-child, th:last-child { text-align:right; }
  ul { padding-left:20px; }
  footer { margin-top:56px; color:var(--muted); font-size:13px; }
</style>
</head>
<body>
<main>
  <p class="muted">方案提案 · 建议值</p>
  <h1>独立住宅 · ${esc(params.lotName || '项目场地')}</h1>
  <p>${esc(siteText || '场地摘要待补充。')}</p>

  <div class="stats">
    <div class="stat"><strong>${total}㎡</strong><span class="muted">总建筑面积</span></div>
    <div class="stat"><strong>${program.ground}/${program.upper}㎡</strong><span class="muted">一/二层</span></div>
    <div class="stat"><strong>${bedrooms} 卧 ${bathrooms} 卫</strong><span class="muted">按任务书配置</span></div>
    <div class="stat"><strong>${program.floors} 层</strong><span class="muted">钢 · 木 · 石材</span></div>
  </div>

  <h2>总图落位</h2>
  <div class="diagram">${svg}</div>
  <p class="muted">用地 ${lotW.toFixed(1)}m × ${lotH.toFixed(1)}m；建筑靠北布置，南向庭院；车道由南侧进入；±0.00 设 ${datum}m，场地高差约 ${levelDrop}m。</p>

  ${sketchHtml ? `<h2>用户草图</h2><div>${sketchHtml}</div>` : ''}

  ${mediaHtml ? `<h2>效果图</h2><div>${mediaHtml}</div>` : ''}

  <h2>分镜脚本</h2>
  ${storyboardHtml}

  <h2>面积分配</h2>
  <table>
    <thead><tr><th>功能区</th><th>面积（㎡）</th></tr></thead>
    <tbody>
      ${rows.map(([name, area]) => `<tr><td>${esc(name)}</td><td>${Number(area).toFixed(1)}</td></tr>`).join('\n      ')}
    </tbody>
  </table>

  <h2>平面 / 剖面 / 立面（示意）</h2>
  ${planSvgs}
  ${sectionSvgHtml}
  ${elevationSvgHtml}

  <h2>平面关系</h2>
  <ul>
    <li>一层：门厅 → 客厅 → 餐厅 → 大厨房；南侧车道进车库，服务区靠北。</li>
    <li>二层：楼梯 → 家庭厅 → 主卧套间与次卧；主卧南向。</li>
    <li>动静分区：一层公共与服务，二层私密居住。</li>
  </ul>

  <h2>材料与构造</h2>
  <ul>
    <li>钢框架：热浸镀锌 + 防火涂料，螺栓节点。</li>
    <li>木格栅：热改性木，铝合金挂件，留通风缝。</li>
    <li>石材基座：本地砂岩/花岗岩，干挂，设防潮层。</li>
    <li>金属坡屋顶：直立锁边，保温防水，檐口通风。</li>
  </ul>

  <h2>三档预算概算（估算）</h2>
  ${budgetHtml}
  <p class="muted">估算口径：土建 45%、装修 35%、机电 12%、景观 8%；不含土地、税费、设计费与不可预见费；可配置 BUDGET_UNIT_PRICES。</p>

  <h2>待确认</h2>
  <ul>
    <li>退界规范与邻建间距。</li>
    <li>精确等高线与雨水排放。</li>
    <li>东侧道路开口许可。</li>
  </ul>

  <footer>本页为方案建议，不作为施工图；面积与尺寸由程序校验，缺失资料已标注。</footer>
</main>
</body>
</html>`;
}

module.exports = { buildProposalPage };
