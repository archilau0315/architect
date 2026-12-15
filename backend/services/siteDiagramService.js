/**
 * 总图示意 SVG：红线、建筑、车库、车道、庭院、道路与指北针
 * 尺寸按项目参数，比例仅为示意
 */
function esc(text) {
  return String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}
function r1(v) {
  return Math.round(v * 10) / 10;
}

function buildSiteSvg({ lotW = 40, lotH = 27.6, total = 350, floors = 2, cars = 2, datum = '', levelDrop = '', name = '项目总图' } = {}) {
  const footprint = total / Math.max(1, floors);
  const buildingW = Math.max(6, Math.round(Math.sqrt(footprint * 1.75) * 2) / 2);
  const buildingH = r1(footprint / buildingW);
  const hasGarage = Number(cars) > 0;
  const garageW = Number(cars) >= 2 ? 6 : 3;
  const garageH = Number(cars) >= 2 ? 6.7 : 5.5;

  const pad = 70;
  const scale = Math.min(22, 820 / Math.max(lotW, 1));
  const w = lotW * scale;
  const h = lotH * scale;
  const svgW = Math.round(w + pad * 2 + 140);
  const svgH = Math.round(h + pad * 2 + 80);
  const x = pad;
  const y = pad;

  const bx = x + 2 * scale;
  const by = y + 2 * scale;
  const bw = buildingW * scale;
  const bh = buildingH * scale;
  const gx = x + (lotW - garageW - 3) * scale;
  const gy = y + (lotH - garageH - 5) * scale;
  const gw = garageW * scale;
  const gh = garageH * scale;
  const drivewayY = y + h - 3 * scale;

  const garageBlock = hasGarage
    ? `<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="#cfd6d8" stroke="#333" stroke-width="2"/>
  <text x="${gx + 6}" y="${gy + 20}" font-size="12" fill="#222">车库 ${Number(cars)} 车位</text>
  <line x1="${gx + gw / 2}" y1="${gy + gh}" x2="${gx + gw / 2}" y2="${y + h}" stroke="#888" stroke-width="8"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" font-family="Arial, 'Microsoft YaHei', sans-serif">
  <rect width="100%" height="100%" fill="#f7f5f0"/>
  <text x="${pad}" y="38" font-size="20" fill="#222">${esc(name)} · 总图示意（建议值）</text>
  <text x="${pad}" y="60" font-size="12" fill="#666">用地 ${lotW.toFixed(1)}m × ${lotH.toFixed(1)}m · 建筑 ${buildingW}m×${buildingH}m · ${floors} 层 ${total}㎡</text>

  <rect x="${x - 55}" y="${y}" width="40" height="${h}" fill="#e8e4dc"/>
  <text x="${x - 50}" y="${y + h / 2}" font-size="12" fill="#555" transform="rotate(-90 ${x - 50} ${y + h / 2})">东侧道路</text>

  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#d0021b" stroke-width="3"/>
  <text x="${x + 6}" y="${y + 18}" font-size="12" fill="#d0021b">红线 · 用地边界</text>

  <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#d9d2c7" stroke="#333" stroke-width="2"/>
  <text x="${bx + 8}" y="${by + 22}" font-size="13" fill="#222">新建住宅 ${buildingW}m×${buildingH}m</text>
  <text x="${bx + 8}" y="${by + 40}" font-size="11" fill="#555">${floors} 层 ${total}㎡</text>

  ${garageBlock}

  <line x1="${x + 24 * scale}" y1="${drivewayY}" x2="${x + w}" y2="${drivewayY}" stroke="#888" stroke-width="8"/>
  <text x="${x + 29 * scale}" y="${drivewayY - 8}" font-size="11" fill="#555">车道</text>
  <text x="${bx + 8}" y="${y + h - 18}" font-size="12" fill="#2e6b3f">南向庭院</text>

  <g transform="translate(${svgW - 70}, 50)">
    <line x1="0" y1="26" x2="0" y2="0" stroke="#222" stroke-width="2"/>
    <polygon points="0,-8 -6,4 6,4" fill="#222"/>
    <text x="-6" y="42" font-size="12" fill="#222">N</text>
  </g>

  <text x="${pad}" y="${svgH - 22}" font-size="11" fill="#777">示意仅表达关系，不作为施工图；退界、等高线与道路开口需补充实测与规范。${datum !== '' ? ` ±0.00 设 ${datum}m。` : ''}</text>
</svg>`;
}

module.exports = { buildSiteSvg };
