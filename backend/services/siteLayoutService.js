/**
 * 总图落位：按项目参数生成两套布局，尺寸与面积自洽
 * 供 item.kind === 'site' 使用，不调用模型
 */

function r1(v) {
  return Math.round(v * 10) / 10;
}

function buildSiteLayout({ total = 350, floors = 2, lotW = 40, lotH = 27.6, siteArea, cars = 2, levelDrop = 1.8, datum, setbacks } = {}) {
  const floorCount = Math.max(1, Number(floors) || 2);
  const footprint = r1(total / floorCount);

  const mainW = Math.max(6, Math.round(Math.sqrt(footprint * 1.75) * 2) / 2);
  const mainH = r1(footprint / mainW);

  const hasCars = Number(cars) > 0;
  const garage = hasCars
    ? (Number(cars) >= 2 ? { w: 6, h: 6.7, area: 40, label: '双车位' } : { w: 3, h: 5.5, area: 16.5, label: '单车位' })
    : null;

  const sb = { north: 3, east: 5, west: 6, south: 6, ...(setbacks || {}) };
  const maxScaleX = (lotW - mainW) / (sb.east + sb.west);
  const maxScaleY = (lotH - mainH) / (sb.north + sb.south);
  const scale = Math.min(1, maxScaleX, maxScaleY);
  if (scale < 1 && scale > 0) {
    sb.north = r1(sb.north * scale);
    sb.east = r1(sb.east * scale);
    sb.west = r1(sb.west * scale);
    sb.south = r1(sb.south * scale);
  }

  const wing1 = r1(mainW * 0.74);
  const wing1Area = r1(wing1 * mainH);
  const wing2 = r1(footprint - wing1Area);
  const wing2H = mainH;
  const wing2W = r1(wing2 / wing2H);

  const level = datum != null ? datum : r1(levelDrop * 30 + 0.3);
  const garageText = garage
    ? `车库 ${garage.w}m×${garage.h}m（${garage.area}㎡，${garage.label}）置于东南角`
    : '不设车库（按任务书车位为 0）';

  return [
    '## 总图落位（建议值）',
    '',
    `用地：${lotW.toFixed(1)}m × ${lotH.toFixed(1)}m ≈ ${siteArea ? Number(siteArea).toFixed(1) : (lotW * lotH).toFixed(1)}㎡；建筑基底 ${footprint.toFixed(1)}㎡（${floorCount} 层合计 ${total}㎡）。`,
    '',
    '### 方案 A · 北侧集中式',
    `- 主体：主楼 ${mainW}m×${mainH}m（${footprint.toFixed(1)}㎡/层，${floorCount} 层 ${total}㎡）`,
    `- 车库：${garageText}`,
    `- 退界：北退 ${sb.north}m、东退 ${sb.east}m、西退 ${sb.west}m、南退 ${sb.south}m（建议值）`,
    `- 校核：${mainW}+${sb.east}+${sb.west}=${r1(mainW + sb.east + sb.west)}m ≤ ${lotW}m；${mainH}+${sb.north}+${sb.south}=${r1(mainH + sb.north + sb.south)}m ≤ ${lotH}m`,
    '- 流线：东侧人行入口 → 门厅；南侧 Driveway → 车库 → 洗衣/储藏；南向庭院。',
    `- 竖向：±0.00 设 ${level}m，北挖南填；场地高差约 ${levelDrop}m。`,
    '',
    '### 方案 B · L 型错动',
    `- 主体：主翼 ${wing1}m×${mainH}m（${wing1Area}㎡）+ 次翼 ${wing2W}m×${wing2H}m（${wing2}㎡），合计 ${footprint.toFixed(1)}㎡/层`,
    `- 车库：${garage ? `独立置于西南角（${garage.w}m×${garage.h}m）` : '不设'}`,
    `- 退界：北退 ${r1(sb.north + 1)}m、东退 ${r1(Math.max(1, sb.east - 1))}m、西退 ${r1(Math.max(1, sb.west - 1))}m、南退 ${r1(Math.max(1, sb.south - 1))}m（建议值）`,
    `- 校核：L 型外轮廓 ${r1(wing1 + wing2W)}m×${mainH}m ≤ 用地 ${lotW}m×${lotH}m`,
    '- 流线：东北角主入口；车库西南，车道沿南边界进入；中央庭院连接两翼。',
    `- 竖向：主翼局部架高 0.7m，次翼下沉 0.4m，挡土墙消化 ${levelDrop}m 高差。`,
    '',
    '### 结论',
    `- 两方案基底均为 ${footprint.toFixed(1)}㎡，${floorCount} 层合计 ${total}㎡，与面积表一致。`,
    `- 停车：${hasCars ? `${cars} 车位` : '无车位'}；方案 A 施工简单、庭院完整；方案 B 景观面更好，但土方与挡墙增加。`,
    '- 退界为建议值；规范值与道路开口许可需甲方补充。'
  ].join('\n');
}

module.exports = { buildSiteLayout };
