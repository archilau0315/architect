/**
 * 总图落位：程序化生成两套布局，尺寸与面积自洽
 * 供 item.kind === 'site' 使用，不调用模型
 */

function buildSiteLayout({ total = 350 } = {}) {
  const footprint = total / 2;
  const lotW = 40;
  const lotH = 27.6;
  const lotArea = 1103.7;

  const mainW = 17.5;
  const mainH = 10;
  const garageW = 6;
  const garageH = 7;

  const schemeA = {
    name: '方案 A · 北侧集中式',
    body: `主楼 ${mainW}m×${mainH}m（${(mainW * mainH).toFixed(1)}㎡/层，两层 ${total}㎡）`,
    garage: `车库 ${garageW}m×${garageH}m（${garageW * garageH}㎡，双车位）置于东南角`,
    setbacks: '北退 3m、东退 5m、西退 6m、南退 6m（建议值）',
    check: `${mainW}+5+6=${(mainW + 11).toFixed(1)}m ≤ ${lotW}m；${mainH}+3+6=${(mainH + 9).toFixed(1)}m ≤ ${lotH}m`
  };

  const schemeB = {
    name: '方案 B · L 型错动',
    body: '主翼 13m×10m（130㎡）+ 次翼 6m×7.5m（45㎡），合计 175㎡/层',
    garage: '车库 6m×7m 独立置于西南角，与主楼脱开形成通廊',
    setbacks: '北退 4m、东退 4m、西退 5m、南退 5m（建议值）',
    check: 'L 型外轮廓 19m×17.5m ≤ 用地 40m×27.6m'
  };

  return [
    '## 总图落位（建议值）',
    '',
    `用地：${lotW.toFixed(1)}m × ${lotH.toFixed(1)}m ≈ ${lotArea}㎡；建筑基底 ${footprint.toFixed(1)}㎡（两层合计 ${total}㎡）。`,
    '',
    `### ${schemeA.name}`,
    `- 主体：${schemeA.body}`,
    `- 车库：${schemeA.garage}`,
    `- 退界：${schemeA.setbacks}`,
    `- 校核：${schemeA.check}`,
    '- 流线：东侧人行入口 → 门厅；南侧 Driveway → 车库 → 洗衣/储藏；南向庭院。',
    '- 竖向：±0.00 设 54.3m，北挖南填；车库 5% 坡道接南侧车道。',
    '',
    `### ${schemeB.name}`,
    `- 主体：${schemeB.body}`,
    `- 车库：${schemeB.garage}`,
    `- 退界：${schemeB.setbacks}`,
    `- 校核：${schemeB.check}`,
    '- 流线：东北角主入口；车库西南，车道沿南边界进入；中央庭院连接两翼。',
    '- 竖向：主翼局部架高 0.7m，次翼下沉 0.4m，挡土墙消化 1.8m 高差。',
    '',
    '### 结论',
    '- 两方案基底均为 175㎡，两层合计 350㎡，与面积表一致。',
    '- 方案 A 施工简单、庭院完整；方案 B 景观面更好，但土方与挡墙增加。',
    '- 退界为建议值；规范值与道路开口许可需甲方补充。'
  ].join('\n');
}

module.exports = { buildSiteLayout };
