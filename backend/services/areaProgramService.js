/**
 * 面积分配表：程序计算，保证合计等于总建筑面积
 * 只用于 item.kind === 'program'，不调用模型
 */

function parseTotal(text) {
  const raw = String(text || '');
  const match = raw.match(/(\d{3,4})\s*(?:平米|平方米|㎡)/);
  const value = match ? Number(match[1]) : 350;
  return value >= 80 && value <= 5000 ? value : 350;
}

function row(name, area) {
  return `| ${name} | ${Number(area).toFixed(1)} |`;
}

function buildAreaProgram({ total = 350 } = {}) {
  const ground = Math.round(total * 0.5);
  const upper = total - ground;

  const floor1 = [
    ['门厅', 10],
    ['客厅', 40],
    ['大厨房', 30],
    ['餐厅', 20],
    ['客用卫生间', 6],
    ['车库（双车位）', 40],
    ['楼梯间', 10],
    ['储藏/设备间', 8],
    ['洗衣房', 6]
  ];
  const used1 = floor1.reduce((sum, item) => sum + item[1], 0);
  floor1.push(['一层走廊', ground - used1]);

  const floor2 = [
    ['主卧 1（卧室）', 20],
    ['主卫 1', 7],
    ['衣帽间 1', 6],
    ['主卧 2（卧室）', 20],
    ['主卫 2', 7],
    ['衣帽间 2', 6],
    ['次卧 3', 12],
    ['次卧 4', 12],
    ['次卧 5', 12],
    ['公卫 3', 5],
    ['公卫 4', 5],
    ['家庭厅', 30],
    ['阳台', 8],
    ['储藏间', 6]
  ];
  const used2 = floor2.reduce((sum, item) => sum + item[1], 0);
  floor2.push(['二层走廊', upper - used2]);

  const lines = [
    '## 面积分配表（建议值）',
    '',
    `总建筑面积：${total} 平方米（两层）`,
    '',
    '### 一层',
    '| 功能区 | 面积（㎡） |',
    '| --- | --- |',
    ...floor1.map(([name, area]) => row(name, area)),
    `| **一层小计** | **${ground.toFixed(1)}** |`,
    '',
    '### 二层',
    '| 功能区 | 面积（㎡） |',
    '| --- | --- |',
    ...floor2.map(([name, area]) => row(name, area)),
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
    '- 以上为建议值，合计已按程序校验，等于总建筑面积；可在地形与结构深化后微调。'
  ];

  return lines.join('\n');
}

module.exports = { buildAreaProgram, parseTotal };
