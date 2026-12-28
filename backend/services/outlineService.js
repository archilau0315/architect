/**
 * 提案大纲：由面积程序 + 场地摘要模板化生成
 * 供 item.kind === 'outline' 使用，不调用模型
 */
const { getProgram } = require('./areaProgramService');

function buildOutline({ total = 350, site = '', params = {} } = {}) {
  const program = getProgram(total, params);
  const { floor1, floor2, ground, upper } = program;
  const area = (list, name) => {
    const item = list.find((entry) => entry.name === name);
    return item ? `${item.area.toFixed(1)}㎡` : '—';
  };
  const masters = floor2.filter((item) => /^主卧/.test(item.name)).length;
  const masterSuite = (
    (floor2.find((i) => i.name === '主卧 1（卧室）')?.area || 0) +
    (floor2.find((i) => i.name === '主卫 1')?.area || 0) +
    (floor2.find((i) => i.name === '衣帽间 1')?.area || 0)
  ).toFixed(1);
  const bedrooms = floor2.filter((item) => /主卧|次卧/.test(item.name)).length;
  const bathrooms = [...floor1, ...floor2].filter((item) => /卫/.test(item.name)).length;
  const garage = floor1.find((item) => /车库/.test(item.name));
  const datum = params.datum != null ? params.datum : '—';
  const levelDrop = params.levelDrop != null ? params.levelDrop : '—';

  const siteLine = String(site || '')
    .replace(/\s+/g, ' ')
    .slice(0, 220)
    .trim();

  const floor1Summary = floor1
    .filter((item) => !/走廊|楼梯间/.test(item.name))
    .map((item) => `${item.name} ${item.area.toFixed(1)}㎡`)
    .join('、');

  const pages = [
    ['封面', `独立住宅方案：${total}㎡、${program.floors} 层、${bedrooms} 卧 ${bathrooms} 卫、钢木石坡屋顶。`],
    ['设计任务', `拆除红线内现有建筑，新建一栋 ${program.floors} 层独立住宅，总建筑面积 ${total}㎡。${params.sketchSummary ? `；用户草图：${String(params.sketchSummary).slice(0, 120)}` : ''}`],
    ['现状场地', siteLine || '场地摘要待补充（红线、道路、标高）。'],
    ['红线与退界', '建设范围限定在红色用地边界内；退界要求资料未提供，需补充。'],
    ['总图落位', `建议建筑靠北布置，南向庭院${garage ? '，车库贴东南角衔接现有车道' : ''}。`],
    ['竖向处理', `场地高差约 ${levelDrop}m；建议 ±0.00 设 ${datum}m，北挖南填。`],
    ['一层布局', floor1Summary + '。'],
    ['二层布局', `主卧套间 ×${masters}（各 ${masterSuite}㎡）、次卧 ${Math.max(0, bedrooms - masters)} 间、家庭厅 ${area(floor2, '家庭厅')}、公卫若干。`],
    ['面积分配', `一层 ${ground.toFixed(1)}㎡，二层 ${upper.toFixed(1)}㎡，合计 ${total}㎡；逐项见面积分配表。`],
    ['材料与立面', '钢框架、木格栅、石材基座，坡屋顶；与道路和地形衔接。'],
    ['流线组织', '人行入口经门厅进入；车行由南侧车道进车库；楼梯居中连接两层。'],
    ['待确认事项', '退界与邻建间距、精确等高线、道路开口许可、结构规范，需甲方补充。']
  ];

  return [
    `## 提案大纲（${pages.length} 页，可按需增删）`,
    '',
    `总建筑面积 ${total}㎡；一层 ${ground.toFixed(1)}㎡、二层 ${upper.toFixed(1)}㎡。`,
    '',
    ...pages.flatMap(([title, point], index) => [`**P${index + 1} ${title}**`, point, ''])
  ].join('\n');
}

module.exports = { buildOutline };
