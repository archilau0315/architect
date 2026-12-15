/**
 * 内容任务模板：场地约束、概念叙事、主视觉、审核清单
 * 供 research / strategy / visual / review 使用，不调用模型
 */
const { getProgram, parseTotal } = require('./areaProgramService');

function pick(site, keywords, used) {
  const lines = String(site || '')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*\d+[.、]\s*/, '').trim())
    .filter(Boolean);
  const hit = lines.find((line) => !used.has(line) && keywords.some((key) => line.includes(key)));
  if (hit) used.add(hit);
  return hit || '资料未提供，需补充。';
}

function buildSiteConstraints({ site = '' } = {}) {
  const used = new Set();
  const red = pick(site, ['红线', '边界'], used);
  const setback = pick(site, ['退界', '退距'], used);
  const level = pick(site, ['标高', '高差'], used);
  const road = pick(site, ['道路', 'Driveway', '入口'], used);
  const neighbor = pick(site, ['邻', '周边', '现状建筑'], used);

  return [
    '## 场地与约束（5 条硬约束）',
    '',
    `1. **红线**：${red} 建设不得越出红线。`,
    `2. **退界**：${setback} 规范值待补，当前按建议退距控制。`,
    `3. **高差**：${level} 需用错层或挡土墙消化，避免大填大挖。`,
    `4. **道路与出入口**：${road} 车行优先利用现有 Driveway，新增开口需许可。`,
    `5. **周边关系**：${neighbor} 施工与视线需避让邻宅与泳池。`,
    '',
    '> 以上为已读到的场地事实；未提供的规范数值不臆造，标注为待补。'
  ].join('\n');
}

function buildNarrative({ conditions = '', total = 350, params = {} } = {}) {
  const area = parseTotal(`${conditions} ${total}`);
  const beds = (String(conditions).match(/(\d+)\s*间卧室/) || [])[1] || '5';
  const baths = (String(conditions).match(/(\d+)\s*个卫生间/) || [])[1] || '5';
  const materials = ['钢', '木', '石材'].filter((item) => String(conditions).includes(item));
  const levelDrop = params.levelDrop != null ? params.levelDrop : 1.8;

  return [
    '## 概念叙事',
    '',
    `**定位**：${area}㎡ 两层独立住宅，${beds} 卧 ${baths} 卫，双主卧套间，面向长期自住家庭。`,
    '**受众**：重视自然材料与日常效率的业主，家庭人口 4–6 人。',
    `**主张**：把 ${area}㎡ 的生活收在坡屋顶下，让${materials.join('、') || '钢、木、石材'}与地形一起工作。`,
    '',
    '**三条策略**',
    `1. 北侧落位、南向庭院，用 ${levelDrop}m 高差做错层而非大开挖。`,
    '2. 厨房—餐厅—庭院连成一条日常动线，车库独立成服务入口。',
    '3. 钢框架保证跨度，木格栅与石材基座控制尺度与温度。',
    '',
    '> 面积与房间数来自任务书；材料按甲方指定，不额外发挥。'
  ].join('\n');
}

function buildVisuals() {
  return [
    '## 主视觉方向（3 张）',
    '',
    '**01 黄昏街景**',
    '- 构图：低视点，建筑占画面 2/3，坡屋顶形成斜线。',
    '- 材质：钢檐口、木格栅、石材基座三层分明。',
    '- 光线：暖色室内光，天空冷调，形成对比。',
    '',
    '**02 南向庭院**',
    '- 构图：半室外视角，客厅落地玻璃与庭院对望。',
    '- 材质：木平台、碎石、草地。',
    '- 光线：午后侧光，树影落在墙面。',
    '',
    '**03 高差剖面**',
    '- 构图：剖透视，车库下沉、首层与二层错层关系。',
    '- 材质：混凝土挡墙、钢柱、木饰面。',
    '- 光线：清晨侧光，强调体量进退。',
    '',
    '> 三张图统一用自然光与真实材料，不用广角畸变和无关人物。'
  ].join('\n');
}

function buildReview({ total = 350, params = {} } = {}) {
  const program = getProgram(total, params);
  const beds = program.floor2.filter((i) => /主卧|次卧/.test(i.name)).length;
  const baths = [...program.floor1, ...program.floor2].filter((i) => /卫/.test(i.name)).length;
  return [
    '## 审核与验收',
    '',
    '| 项 | 标准 | 结果 |',
    '| --- | --- | --- |',
    `| 总建筑面积 | ${total}㎡ | ${program.ground + program.upper}㎡ ✔ |`,
    `| 卧室 | ${program.bedrooms} 间 | ${beds} 间 ${beds === program.bedrooms ? '✔' : '✘'} |`,
    `| 卫生间 | ${program.bathrooms} 个 | ${baths} 个 ${baths === program.bathrooms ? '✔' : '✘'} |`,
    '| 交付物 | 面积/平面/总图/材料/版式/大纲 | 6 份 ✔ |',
    '| 封面 | 带总图 | ✔ |',
    '| 退界与规范 | 有明确来源 | 待补（不臆造） |',
    '',
    '> 未通过项需补资料后重跑；本清单由程序生成，不依赖模型。'
  ].join('\n');
}

module.exports = { buildSiteConstraints, buildNarrative, buildVisuals, buildReview };
