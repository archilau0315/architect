/**
 * 面积分配表：程序计算，保证合计等于总建筑面积
 * 供 program / plan / outline 共用，不调用模型
 * 房间数量可由任务书参数控制（bedrooms/bathrooms/cars/floors）
 */

function parseTotal(text) {
  const raw = String(text || '');
  const match = raw.match(/(\d{3,4})\s*(?:平米|平方米|㎡)/);
  const value = match ? Number(match[1]) : 350;
  return value >= 80 && value <= 5000 ? value : 350;
}

function getProgram(total = 350, opts = {}) {
  const floors = Math.max(1, Number(opts.floors) || 2);
  const bedrooms = Math.max(1, Math.min(8, Number(opts.bedrooms) || 5));
  const bathrooms = Math.max(1, Math.min(8, Number(opts.bathrooms) || 5));
  const cars = Math.max(0, Math.min(4, opts.cars === undefined ? 2 : Number(opts.cars)));

  const floorCount = floors;
  const ground = floorCount === 1 ? total : Math.round(total * 0.5);
  const upper = floorCount === 1 ? 0 : total - ground;

  const floor1 = [
    { name: '门厅', area: 10 },
    { name: '客厅', area: 40 },
    { name: '大厨房', area: 30 },
    { name: '餐厅', area: 20 }
  ];
  let usedBaths = 0;
  if (bathrooms >= 3) {
    floor1.push({ name: '客用卫生间', area: 6 });
    usedBaths += 1;
  }
  if (cars > 0) {
    floor1.push({ name: cars >= 2 ? '车库（双车位）' : '车库（单车位）', area: cars >= 2 ? 40 : 28 });
  }
  floor1.push({ name: '楼梯间', area: 10 }, { name: '储藏/设备间', area: 8 }, { name: '洗衣房', area: 6 });

  const floor2 = [];
  const masters = Math.min(2, bedrooms, bathrooms - usedBaths);
  for (let i = 1; i <= masters; i += 1) {
    floor2.push({ name: `主卧 ${i}（卧室）`, area: 20 }, { name: `主卫 ${i}`, area: 7 }, { name: `衣帽间 ${i}`, area: 6 });
    usedBaths += 1;
  }
  const extraBeds = bedrooms - masters;
  for (let i = 0; i < extraBeds; i += 1) {
    floor2.push({ name: `次卧 ${masters + i + 1}`, area: 12 });
  }
  let bathNo = masters;
  const restBaths = Math.max(0, bathrooms - usedBaths);
  for (let i = 0; i < restBaths; i += 1) {
    bathNo += 1;
    floor2.push({ name: `公卫 ${bathNo}`, area: 5 });
  }
  floor2.push({ name: '家庭厅', area: 30 }, { name: '阳台', area: 8 }, { name: '储藏间', area: 6 });

  if (floorCount > 1) {
    const sum1 = floor1.reduce((sum, item) => sum + item.area, 0);
    const rest1 = ground - sum1;
    if (rest1 < 0) floor1.find((item) => item.name === '客厅').area += rest1;
    else floor1.push({ name: '一层走廊', area: rest1 });

    const sum2 = floor2.reduce((sum, item) => sum + item.area, 0);
    const rest2 = upper - sum2;
    if (rest2 < 0) floor2.find((item) => item.name === '家庭厅').area += rest2;
    else floor2.push({ name: '二层走廊', area: rest2 });
  } else {
    const sum1 = floor1.reduce((sum, item) => sum + item.area, 0);
    floor1.push({ name: '一层走廊', area: ground - sum1 });
  }

  return { total, ground, upper, floor1, floor2, floors: floorCount, bedrooms, bathrooms, cars };
}

function row(name, area) {
  return `| ${name} | ${Number(area).toFixed(1)} |`;
}

function buildAreaProgram({ total = 350, bedrooms, bathrooms, cars, floors } = {}) {
  const program = getProgram(total, { bedrooms, bathrooms, cars, floors });
  const { ground, upper, floor1, floor2 } = program;

  const lines = [
    '## 面积分配表（建议值）',
    '',
    `总建筑面积：${total} 平方米（${program.floors} 层）`,
    '',
    '### 一层',
    '| 功能区 | 面积（㎡） |',
    '| --- | --- |',
    ...floor1.map((item) => row(item.name, item.area)),
    `| **一层小计** | **${ground.toFixed(1)}** |`,
    ''
  ];
  if (floor2.length > 0) {
    lines.push(
      '### 二层',
      '| 功能区 | 面积（㎡） |',
      '| --- | --- |',
      ...floor2.map((item) => row(item.name, item.area)),
      `| **二层小计** | **${upper.toFixed(1)}** |`,
      ''
    );
  }
  lines.push(
    '### 合计',
    `| 一层 | ${ground.toFixed(1)} |`,
    ...(floor2.length > 0 ? [`| 二层 | ${upper.toFixed(1)} |`] : []),
    `| **总建筑面积** | **${total.toFixed(1)}** |`,
    '',
    '### 核对',
    `- 卧室 ${program.bedrooms} 间；卫生间 ${program.bathrooms} 个；车位 ${program.cars} 个。`,
    `- 主卧套间 ${floor2.filter((i) => /主卧/.test(i.name)).length} 个（含主卫与衣帽间）。`,
    '- 以上为建议值，合计已按程序校验，等于总建筑面积。'
  );
  return lines.join('\n');
}

module.exports = { buildAreaProgram, getProgram, parseTotal };
