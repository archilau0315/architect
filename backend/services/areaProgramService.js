/**
 * 面积分配表：程序计算，保证合计等于总建筑面积
 * 供 item.kind === 'program' 与 'plan' 共用，不调用模型
 */

function parseTotal(text) {
  const raw = String(text || '');
  const match = raw.match(/(\d{3,4})\s*(?:平米|平方米|㎡)/);
  const value = match ? Number(match[1]) : 350;
  return value >= 80 && value <= 5000 ? value : 350;
}

function getProgram(total = 350) {
  const ground = Math.round(total * 0.5);
  const upper = total - ground;

  const floor1 = [
    { name: '门厅', area: 10 },
    { name: '客厅', area: 40 },
    { name: '大厨房', area: 30 },
    { name: '餐厅', area: 20 },
    { name: '客用卫生间', area: 6 },
    { name: '车库（双车位）', area: 40 },
    { name: '楼梯间', area: 10 },
    { name: '储藏/设备间', area: 8 },
    { name: '洗衣房', area: 6 }
  ];
  const floor2 = [
    { name: '主卧 1（卧室）', area: 20 },
    { name: '主卫 1', area: 7 },
    { name: '衣帽间 1', area: 6 },
    { name: '主卧 2（卧室）', area: 20 },
    { name: '主卫 2', area: 7 },
    { name: '衣帽间 2', area: 6 },
    { name: '次卧 3', area: 12 },
    { name: '次卧 4', area: 12 },
    { name: '次卧 5', area: 12 },
    { name: '公卫 3', area: 5 },
    { name: '公卫 4', area: 5 },
    { name: '家庭厅', area: 30 },
    { name: '阳台', area: 8 },
    { name: '储藏间', area: 6 }
  ];

  const sum1 = floor1.reduce((sum, item) => sum + item.area, 0);
  const rest1 = ground - sum1;
  if (rest1 < 0) {
    floor1.find((item) => item.name === '客厅').area += rest1;
  } else {
    floor1.push({ name: '一层走廊', area: rest1 });
  }

  const sum2 = floor2.reduce((sum, item) => sum + item.area, 0);
  const rest2 = upper - sum2;
  if (rest2 < 0) {
    floor2.find((item) => item.name === '家庭厅').area += rest2;
  } else {
    floor2.push({ name: '二层走廊', area: rest2 });
  }

  return { total, ground, upper, floor1, floor2 };
}

function row(name, area) {
  return `| ${name} | ${Number(area).toFixed(1)} |`;
}

function buildAreaProgram({ total = 350 } = {}) {
  const program = getProgram(total);
  const { ground, upper } = program;

  return [
    '## 面积分配表（建议值）',
    '',
    `总建筑面积：${total} 平方米（两层）`,
    '',
    '### 一层',
    '| 功能区 | 面积（㎡） |',
    '| --- | --- |',
    ...program.floor1.map((item) => row(item.name, item.area)),
    `| **一层小计** | **${ground.toFixed(1)}** |`,
    '',
    '### 二层',
    '| 功能区 | 面积（㎡） |',
    '| --- | --- |',
    ...program.floor2.map((item) => row(item.name, item.area)),
    `| **二层小计** | **${upper.toFixed(1)}** |`,
    '',
    '### 合计',
    `| 一层 | ${ground.toFixed(1)} |`,
    `| 二层 | ${upper.toFixed(1)} |`,
    `| **总建筑面积** | **${total.toFixed(1)}** |`,
    '',
    '### 核对',
    '- 卧室 5 间：主卧 1、主卧 2、次卧 3、次卧 4、次卧 5。',
    '- 卫生间 5 个：主卫 1、主卫 2、客用卫生间、公卫 3、公卫 4。',
    '- 两个主卧套间均含独立卫生间与衣帽间。',
    '- 大厨房与餐厅相邻；车库双车位。',
    '- 以上为建议值，合计已按程序校验，等于总建筑面积。'
  ].join('\n');
}

module.exports = { buildAreaProgram, getProgram, parseTotal };
