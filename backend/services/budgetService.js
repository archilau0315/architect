/**
 * 三档预算概算：按建筑面积 × 单方造价档位，确定性生成
 * 单价可通过环境变量 BUDGET_UNIT_PRICES 配置（基础/品质/豪华 元/㎡）
 */
const { saveText } = require('./studioAssets');

const DEFAULT_PRICES = { basic: 3500, quality: 5500, luxury: 8000 };
const SPLIT = [
  { key: 'structure', label: '土建与结构', pct: 0.45 },
  { key: 'fitout', label: '装修与材料', pct: 0.35 },
  { key: 'mep', label: '机电与设备', pct: 0.12 },
  { key: 'landscape', label: '景观与室外', pct: 0.08 }
];

function unitPrices() {
  const raw = process.env.BUDGET_UNIT_PRICES;
  if (!raw) return DEFAULT_PRICES;
  const parsed = {};
  raw.split(',').forEach((pair) => {
    const [key, value] = pair.split(':').map((s) => s.trim());
    if (key && Number(value) > 0) parsed[key] = Number(value);
  });
  return { ...DEFAULT_PRICES, ...parsed };
}

function computeBudget({ total = 350 } = {}) {
  const prices = unitPrices();
  return ['basic', 'quality', 'luxury'].map((key) => {
    const label = { basic: '基础', quality: '品质', luxury: '豪华' }[key];
    const price = prices[key];
    const sum = Math.round(total * price);
    return { key, label, price, sum, breakdown: SPLIT.map((part) => ({ label: part.label, amount: Math.round(sum * part.pct) })) };
  });
}

function buildBudget({ total = 350, params = {}, projectId = null } = {}) {
  const rows = computeBudget({ total });

  const csvLines = ['档位,单方造价(元/㎡),建筑面积(㎡),合计(元),土建与结构(元),装修与材料(元),机电与设备(元),景观与室外(元)'];
  rows.forEach((row) => {
    csvLines.push([row.label, row.price, total, row.sum, ...row.breakdown.map((b) => b.amount)].join(','));
  });
  const filename = `budget-${projectId || 'project'}-${Date.now()}.csv`;
  const url = saveText('\uFEFF' + csvLines.join('\n'), filename);

  const lines = [
    '## 三档预算概算（估算）',
    '',
    `建筑面积 ${total}㎡；单方造价按 ${rows.map((r) => `${r.label} ¥${r.price}/㎡`).join('、')} 计（可配置 BUDGET_UNIT_PRICES）。`,
    '',
    '| 档位 | 单方 (元/㎡) | 合计 (万元) | 土建与结构 | 装修与材料 | 机电与设备 | 景观与室外 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row.label} | ${row.price} | ${(row.sum / 10000).toFixed(1)} | ${row.breakdown.map((b) => (b.amount / 10000).toFixed(1) + '万').join(' | ')} |`),
    '',
    `CSV 下载：${url}`,
    '',
    '> 估算口径：土建 45%、装修 35%、机电 12%、景观 8%；不含土地、税费、设计费与不可预见费，实价需按当地询价。'
  ];
  return lines.join('\n');
}

module.exports = { buildBudget, computeBudget, unitPrices };
