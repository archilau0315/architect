/**
 * 案例与先例研究：从工作室资料库检索相关内容（不编造外部案例）
 */
const knowledgeService = require('./knowledgeService');

async function buildPrecedent({ userId, project, item }) {
  const raw = [project?.design_conditions, item?.raw_input, project?.name]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
  const tokens = (raw.match(/[\u4e00-\u9fa5]{2,4}/g) || []).slice(0, 10);
  const queries = [project?.name, ...tokens, '住宅', '案例', '设计'].filter(Boolean);
  let query = queries[0] || '设计 先例';

  let hits = [];
  const seen = new Set();
  for (const candidate of queries) {
    if (hits.length >= 4) break;
    try {
      const found = (await knowledgeService.search(userId, candidate)).results.slice(0, 4);
      for (const hit of found) {
        if (seen.has(hit.id)) continue;
        seen.add(hit.id);
        hits.push(hit);
        if (query === queries[0]) query = candidate;
      }
    } catch {
      /* 下一个检索词 */
    }
  }
  hits = hits.slice(0, 4);

  const lines = ['## 案例与先例研究', '', `检索词：${query}`, ''];
  if (hits.length === 0) {
    lines.push('资料库暂无匹配先例。建议先导入案例目录或案例文本，再重新运行本任务。', '', '> 不编造外部案例；联网检索可在后续阶段接入。');
  } else {
    lines.push('### 命中资料（按相关度）');
    hits.forEach((hit, index) => {
      lines.push(`${index + 1}. **${hit.sourceName}** — ${String(hit.content).replace(/\s+/g, ' ').slice(0, 180)}`);
    });
    lines.push('', '### 可借鉴点', '- 对照命中片段，检查本方案总图、材料与空间组织是否一致。', '- 与任务书冲突处，以任务书为准。', '', '> 先例来自工作室资料库，引用时请回看原文。');
  }
  return lines.join('\n');
}

module.exports = { buildPrecedent };
