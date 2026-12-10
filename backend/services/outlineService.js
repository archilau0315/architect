/**
 * 提案大纲：由面积程序 + 场地摘要模板化生成
 * 供 item.kind === 'outline' 使用，不调用模型
 */
const { getProgram } = require('./areaProgramService');

function buildOutline({ total = 350, site = '' } = {}) {
  const program = getProgram(total);
  const { floor1, floor2, ground, upper } = program;
  const area = (list, name) => {
    const item = list.find((entry) => entry.name === name);
    return item ? `${item.area.toFixed(1)}㎡` : '—';
  };
  const masterSuite = (
    (floor2.find((i) => i.name === '主卧 1（卧室）')?.area || 0) +
    (floor2.find((i) => i.name === '主卫 1')?.area || 0) +
    (floor2.find((i) => i.name === '衣帽间 1')?.area || 0)
  ).toFixed(1);

  const siteLine = String(site || '')
    .replace(/\s+/g, ' ')
    .slice(0, 220)
    .trim();

  const pages = [
    ['封面', `独立住宅方案：${total}㎡、两层、5 卧 5 卫、钢木石坡屋顶。`],
    ['设计任务', `拆除红线内现有建筑，新建一栋两层独立住宅，总建筑面积 ${total}㎡。`],
    ['现状场地', siteLine || '场地摘要待补充（红线、道路、标高）。'],
    ['红线与退界', '建设范围限定在红色用地边界内；退界要求资料未提供，需补充。'],
    ['总图落位', '建议建筑靠北布置，南向庭院，车库贴东南角衔接现有 Driveway。'],
    ['竖向处理', '场地北高南低约 1.8m；建议 ±0.00 设 54.3m，北挖南填，车库 5% 坡道。'],
    ['一层布局', `门厅 ${area(floor1, '门厅')}、客厅 ${area(floor1, '客厅')}、大厨房 ${area(floor1, '大厨房')}、餐厅 ${area(floor1, '餐厅')}、客卫 ${area(floor1, '客用卫生间')}、车库 ${area(floor1, '车库（双车位）')}。`],
    ['二层布局', `主卧套间 ×2（各 ${masterSuite}㎡）、次卧 3 间（各 ${area(floor2, '次卧 3')}）、家庭厅 ${area(floor2, '家庭厅')}、公卫 2 个。`],
    ['面积分配', `一层 ${ground.toFixed(1)}㎡，二层 ${upper.toFixed(1)}㎡，合计 ${total}㎡；逐项见面积分配表。`],
    ['材料与立面', '钢框架、木格栅、石材基座，坡屋顶；与道路和地形衔接。'],
    ['流线组织', '人行东侧入口经门厅进入；车行南侧车道进车库；楼梯居中连接两层。'],
    ['待确认事项', '退界与邻建间距、精确等高线、道路开口许可、结构规范，需甲方补充。']
  ];

  return [
    '## 提案大纲（12 页）',
    '',
    `总建筑面积 ${total}㎡；一层 ${ground.toFixed(1)}㎡、二层 ${upper.toFixed(1)}㎡。`,
    '',
    ...pages.flatMap(([title, point], index) => [`**P${index + 1} ${title}**`, point, ''])
  ].join('\n');
}

module.exports = { buildOutline };
