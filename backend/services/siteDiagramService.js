/**
 * 总图示意 SVG：红线、建筑、车库、车道、庭院、道路与指北针
 * 尺寸按 Lot 4 DP 6678：用地约 40.0m × 27.6m（1103.7㎡）
 */
function esc(text) {
  return String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function buildSiteSvg({ lotW = 40, lotH = 27.6, name = 'Lot 4 DP 6678' } = {}) {
  const pad = 70;
  const scale = 22;
  const w = lotW * scale;
  const h = lotH * scale;
  const svgW = Math.round(w + pad * 2 + 120);
  const svgH = Math.round(h + pad * 2 + 60);
  const x = pad;
  const y = pad;

  const building = { x: x + 2 * scale, y: y + 2 * scale, w: 15 * scale, h: 10 * scale };
  const garage = { x: x + 27 * scale, y: y + 18 * scale, w: 6 * scale, h: 7 * scale };
  const drivewayY = y + h - 3 * scale;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" font-family="Arial, 'Microsoft YaHei', sans-serif">
  <rect width="100%" height="100%" fill="#f7f5f0"/>
  <text x="${pad}" y="38" font-size="20" fill="#222">${esc(name)} · 总图示意（建议值）</text>
  <text x="${pad}" y="60" font-size="12" fill="#666">用地 ${lotW.toFixed(1)}m × ${lotH.toFixed(1)}m ≈ 1103.7㎡ · 建筑 15m×10m · 车库 6m×7m</text>

  <rect x="${x - 55}" y="${y}" width="40" height="${h}" fill="#e8e4dc"/>
  <text x="${x - 50}" y="${y + h / 2}" font-size="12" fill="#555" transform="rotate(-90 ${x - 50} ${y + h / 2})">Chelmsford Avenue</text>

  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#d0021b" stroke-width="3"/>
  <text x="${x + 6}" y="${y + 18}" font-size="12" fill="#d0021b">红线 · 用地边界</text>

  <rect x="${building.x}" y="${building.y}" width="${building.w}" height="${building.h}" fill="#d9d2c7" stroke="#333" stroke-width="2"/>
  <text x="${building.x + 10}" y="${building.y + 24}" font-size="13" fill="#222">新建住宅 15m×10m</text>
  <text x="${building.x + 10}" y="${building.y + 42}" font-size="11" fill="#555">两层 350㎡</text>

  <rect x="${garage.x}" y="${garage.y}" width="${garage.w}" height="${garage.h}" fill="#cfd6d8" stroke="#333" stroke-width="2"/>
  <text x="${garage.x + 8}" y="${garage.y + 22}" font-size="12" fill="#222">车库</text>
  <text x="${garage.x + 8}" y="${garage.y + 38}" font-size="11" fill="#555">双车位</text>

  <line x1="${garage.x + garage.w / 2}" y1="${garage.y + garage.h}" x2="${garage.x + garage.w / 2}" y2="${y + h}" stroke="#888" stroke-width="8"/>
  <line x1="${x + 24 * scale}" y1="${drivewayY}" x2="${x + w}" y2="${drivewayY}" stroke="#888" stroke-width="8"/>
  <text x="${x + 29 * scale}" y="${drivewayY - 8}" font-size="11" fill="#555">Driveway</text>

  <text x="${building.x}" y="${building.y - 10}" font-size="11" fill="#555">北侧退界 3m（建议）</text>
  <text x="${x + w - 92}" y="${y + h / 2}" font-size="11" fill="#555">东侧退界 5m</text>
  <text x="${x - 46}" y="${building.y + building.h + 150}" font-size="11" fill="#555">西侧退界 6m</text>

  <text x="${building.x + 8}" y="${y + h - 18}" font-size="12" fill="#2e6b3f">南向庭院</text>
  <line x1="${garage.x + garage.w}" y1="${y + 6}" x2="${garage.x + garage.w}" y2="${y + h - 6}" stroke="#2e6b3f" stroke-width="1" stroke-dasharray="4 4"/>

  <g transform="translate(${svgW - 70}, 50)">
    <line x1="0" y1="26" x2="0" y2="0" stroke="#222" stroke-width="2"/>
    <polygon points="0,-8 -6,4 6,4" fill="#222"/>
    <text x="-6" y="42" font-size="12" fill="#222">N</text>
  </g>

  <text x="${pad}" y="${svgH - 22}" font-size="11" fill="#777">示意仅表达关系，不作为施工图；退界、等高线与道路开口需补充实测与规范。</text>
</svg>`;
}

module.exports = { buildSiteSvg };
