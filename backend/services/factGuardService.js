/**
 * 事实校验：对话/任务输出中的金额类数值，如果资料中没有，标记待核实
 * 只处理金额（元 / $ / ¥），避免误伤尺寸与面积
 */

const MONEY = /([$¥￥]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:万)?元)(?:\s*\/\s*(?:㎡|平方米|平米|m2))?/g;

function digitsOf(raw) {
  const match = String(raw).match(/\d[\d,]*(?:\.\d+)?/);
  return match ? match[0].replace(/,/g, '') : '';
}

function guardMoney(text, sources) {
  const source = String(sources || '');
  const flags = [];
  const cleaned = String(text || '').replace(MONEY, (match) => {
    const digits = digitsOf(match);
    if (digits && source.includes(digits)) return match;
    flags.push(match.trim());
    return '〔待核实〕';
  });

  if (flags.length === 0) return { text: cleaned, flags: [] };

  const unique = [...new Set(flags)];
  return {
    text: `${cleaned}\n\n> 事实校验：以下金额资料中未提供，已标记待核实：${unique.join('、')}`,
    flags: unique
  };
}

module.exports = { guardMoney };
