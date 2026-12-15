/**
 * 图纸 SVG：平面 / 剖面 / 立面（示意级，按几何雏形绘制）
 */
const { buildGeometry } = require('./geometryService');
const { saveText } = require('./studioAssets');

function esc(text) {
  return String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

const INK = '#222';
const LINE = '#333';
const MUTED = '#666';

function floorPlanSvg({ plan, geometry, params, scale = 14, pad = 60 }) {
  const W = geometry.width * scale;
  const D = geometry.depth * scale;
  const svgW = Math.round(W + pad * 2 + 20);
  const svgH = Math.round(D + pad * 2 + 40);
  const ox = pad;
  const oy = pad + 20;
  const rects = [...plan.bands[0], ...plan.bands[1]].map((room) => {
    const x = ox + room.x * scale;
    const y = oy + room.y * scale;
    const w = Math.max(1, room.w * scale);
    const h = Math.max(1, room.h * scale);
    const fontSize = w < 60 ? 8 : 10;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="${LINE}" stroke-width="1.2"/>
  <text x="${x + 4}" y="${y + 14}" font-size="${fontSize}" fill="${INK}">${esc(room.name)}</text>
  <text x="${x + 4}" y="${y + 26}" font-size="${fontSize - 1}" fill="${MUTED}">${room.area.toFixed(1)}㎡</text>`;
  }).join('\n  ');
  const c = plan.corridor;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" font-family="Arial, 'Microsoft YaHei', sans-serif">
  <rect width="100%" height="100%" fill="#faf9f6"/>
  <text x="${pad}" y="34" font-size="18" fill="${INK}">${esc(plan.title)} · 示意（建议值）</text>
  <text x="${pad}" y="54" font-size="11" fill="${MUTED}">建筑 ${geometry.width}m × ${geometry.depth}m · ${plan.floor === 1 ? params.totalArea / 2 : params.totalArea / 2}㎡ 示意 · 比例 ${scale}px/m</text>
  <rect x="${ox}" y="${oy}" width="${W}" height="${D}" fill="#fff" stroke="${INK}" stroke-width="2.5"/>
  ${rects}
  <rect x="${ox + c.x * scale}" y="${oy + c.y * scale}" width="${Math.max(1, c.w * scale)}" height="${Math.max(1, c.h * scale)}" fill="#f1ede4" stroke="${LINE}" stroke-width="0.8" stroke-dasharray="4 3"/>
  <text x="${ox + 6}" y="${oy + (c.y + c.h / 2) * scale + 3}" font-size="9" fill="${MUTED}">走廊</text>
  <g transform="translate(${svgW - 40}, ${svgH - 60})">
    <line x1="0" y1="26" x2="0" y2="0" stroke="${INK}" stroke-width="1.5"/>
    <polygon points="0,-6 -4,3 4,3" fill="${INK}"/>
    <text x="-4" y="38" font-size="10" fill="${INK}">N</text>
  </g>
  <text x="${pad}" y="${svgH - 18}" font-size="10" fill="${MUTED}">房间为按面积的矩形示意，不代表真实开间；门窗与结构待深化。</text>
</svg>`;
}

function sectionSvg({ geometry, params, scale = 14, pad = 60 }) {
  const W = geometry.width * scale;
  const floorH = geometry.floorHeight * scale;
  const floors = params.floors || 2;
  const roofH = geometry.roofRise * scale;
  const groundY = pad + floors * floorH + roofH + 40;
  const ox = pad;
  const svgW = Math.round(W + pad * 2 + 140);
  const svgH = Math.round(groundY + 90);
  const drop = Math.max(4, (params.levelDrop || 1.8) * scale);
  const lines = [];
  for (let f = 0; f < floors; f += 1) {
    const y = groundY - f * floorH;
    lines.push(`<line x1="${ox - 30}" y1="${y}" x2="${ox + W + 30}" y2="${y}" stroke="${LINE}" stroke-width="1"/>`);
    lines.push(`<text x="${ox + W + 40}" y="${y - 4}" font-size="10" fill="${MUTED}">${f === 0 ? `±0.00 = ${params.datum}m` : `${f}F +${(f * geometry.floorHeight).toFixed(1)}m`}</text>`);
  }
  const roofTop = groundY - floors * floorH - roofH;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" font-family="Arial, 'Microsoft YaHei', sans-serif">
  <rect width="100%" height="100%" fill="#faf9f6"/>
  <text x="${pad}" y="34" font-size="18" fill="${INK}">剖面示意 · ${floors} 层 · 坡屋顶</text>
  <text x="${pad}" y="54" font-size="11" fill="${MUTED}">场地高差约 ${params.levelDrop}m；${params.lotW}×${params.lotH}m 用地</text>
  <rect x="${ox}" y="${groundY - floors * floorH}" width="${W}" height="${floors * floorH}" fill="#fff" stroke="${INK}" stroke-width="2"/>
  <polygon points="${ox},${groundY - floors * floorH} ${ox + W / 2},${roofTop} ${ox + W},${groundY - floors * floorH}" fill="#e8e2d6" stroke="${INK}" stroke-width="2"/>
  ${lines.join('\n  ')}
  <line x1="${ox - 40}" y1="${groundY}" x2="${ox + 20}" y2="${groundY}" stroke="${MUTED}" stroke-width="1.5"/>
  <line x1="${ox + 20}" y1="${groundY}" x2="${ox + W + 40}" y2="${groundY + drop}" stroke="${MUTED}" stroke-width="1.5"/>
  <text x="${ox - 40}" y="${groundY + 18}" font-size="10" fill="${MUTED}">地面（北高南低，高差 ${params.levelDrop}m）</text>
</svg>`;
}

function elevationSvg({ geometry, params, scale = 14, pad = 60 }) {
  const W = geometry.width * scale;
  const floorH = geometry.floorHeight * scale;
  const floors = params.floors || 2;
  const roofH = geometry.roofRise * scale;
  const groundY = pad + floors * floorH + roofH + 40;
  const ox = pad;
  const svgW = Math.round(W + pad * 2 + 40);
  const svgH = Math.round(groundY + 80);
  const baseH = 0.9 * scale;
  const windows = [];
  for (let f = 0; f < floors; f += 1) {
    const y = groundY - (f + 1) * floorH + 40;
    const count = 4;
    for (let i = 0; i < count; i += 1) {
      const wx = ox + 30 + i * ((W - 80) / count) + 8;
      windows.push(`<rect x="${wx}" y="${y}" width="${Math.max(18, (W - 120) / count - 20)}" height="${floorH - 90}" fill="#cfe0ea" stroke="${LINE}" stroke-width="1"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" font-family="Arial, 'Microsoft YaHei', sans-serif">
  <rect width="100%" height="100%" fill="#faf9f6"/>
  <text x="${pad}" y="34" font-size="18" fill="${INK}">立面示意 · 钢 · 木 · 石材 · 坡屋顶</text>
  <text x="${pad}" y="54" font-size="11" fill="${MUTED}">建筑宽度 ${geometry.width}m，${floors} 层，屋顶坡度示意</text>
  <rect x="${ox}" y="${groundY - floors * floorH}" width="${W}" height="${floors * floorH}" fill="#efe9dd" stroke="${INK}" stroke-width="2"/>
  <rect x="${ox}" y="${groundY - baseH}" width="${W}" height="${baseH}" fill="#b9b1a3"/>
  <polygon points="${ox - 8},${groundY - floors * floorH} ${ox + W / 2},${groundY - floors * floorH - roofH} ${ox + W + 8},${groundY - floors * floorH}" fill="#8c8c8c" stroke="${INK}" stroke-width="2"/>
  ${windows.join('\n  ')}
  <line x1="${ox - 30}" y1="${groundY}" x2="${ox + W + 30}" y2="${groundY}" stroke="${MUTED}" stroke-width="1.5"/>
  <text x="${ox}" y="${groundY - floors * floorH - roofH - 8}" font-size="10" fill="${MUTED}">金属坡屋顶</text>
</svg>`;
}

function buildAllDrawings({ total, params }) {
  const program = require('./areaProgramService').getProgram(total, params);
  const floors = Math.max(1, params.floors || 2);
  const geometry = buildGeometry({ program, floors });
  const svgs = {};
  geometry.plans.forEach((plan) => {
    svgs[`floor${plan.floor}`] = floorPlanSvg({ plan, geometry, params });
  });
  svgs.section = sectionSvg({ geometry, params });
  svgs.elevation = elevationSvg({ geometry, params });
  return { geometry, svgs };
}

function saveAllDrawings(projectId, drawings) {
  const urls = {};
  Object.entries(drawings.svgs).forEach(([key, svg]) => {
    urls[key] = saveText(svg, `drawing-${projectId}-${key}.svg`);
  });
  return urls;
}


function buildDrawingsText({ total, params, projectId = null }) {
  const drawings = buildAllDrawings({ total, params });
  const urls = projectId ? saveAllDrawings(projectId, drawings) : {};
  const g = drawings.geometry;
  const labels = { floor1: '一层平面', floor2: '二层平面', section: '剖面', elevation: '立面' };
  const lines = [
    '## 图纸（示意）',
    '',
    `建筑 ${g.width}m×${g.depth}m，${params.floors} 层，坡屋顶；房间按面积矩形示意，不代表真实开间。`,
    '',
    '### 图纸文件'
  ];
  Object.entries(urls).forEach(([key, url]) => {
    lines.push(`- ${labels[key] || key}：${url}`);
  });
  lines.push('', '> 示意级，不作施工图；门窗、结构、尺寸与竖向待深化。');
  return lines.join('\n');
}

module.exports = { buildAllDrawings, buildDrawingsText, saveAllDrawings, floorPlanSvg, sectionSvg, elevationSvg };
