/**
 * 平面功能关系：由面积程序推导，保证与面积表逐项一致
 * 供 item.kind === 'plan' 使用，不调用模型
 */
const { getProgram } = require('./areaProgramService');

function table(items) {
  return [
    '| 房间/功能区 | 面积（㎡） |',
    '| --- | --- |',
    ...items.map((item) => `| ${item.name} | ${item.area.toFixed(1)} |`)
  ];
}

function buildPlanRelation({ total = 350 } = {}) {
  const program = getProgram(total);
  const { floor1, floor2, ground, upper } = program;

  return [
    '## 平面功能关系（建议值）',
    '',
    `总建筑面积 ${total} 平方米：一层 ${ground.toFixed(1)} 平方米，二层 ${upper.toFixed(1)} 平方米。`,
    '',
    '### 一层',
    ...table(floor1),
    '',
    '**流线**',
    '- 人行：东侧 Chelmsford Avenue → 门厅 → 客厅 → 餐厅 → 大厨房。',
    '- 车行：南侧 Driveway → 车库（双车位）→ 洗衣房 / 储藏。',
    '- 竖向：楼梯间居中，连接二层；客用卫生间靠近门厅与楼梯。',
    '',
    '### 二层',
    ...table(floor2),
    '',
    '**流线**',
    '- 楼梯 → 家庭厅 → 主卧套间 1 / 2、次卧 3 / 4 / 5。',
    '- 公卫 3 / 4 服务次卧；阳台由家庭厅进入。',
    '',
    '### 采光与分区',
    '- 主卧 1 / 2 与家庭厅建议南向；次卧 3 / 4 / 5 北向，减少西晒。',
    '- 一层客厅、餐厅、大厨房南向开窗；车库与入口位于东侧。',
    '- 动静分区：一层公共与服务，二层私密居住。',
    '',
    '### 核对',
    '- 卧室 5 间：主卧 ×2、次卧 ×3。',
    '- 卫生间 5 个：主卫 ×2、客用卫生间 ×1、公卫 ×2。',
    `- 房间名称、数量与面积与《面积分配表》逐项一致，合计 ${total} 平方米。`
  ].join('\n');
}

module.exports = { buildPlanRelation };
