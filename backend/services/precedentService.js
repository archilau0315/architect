/**
 * 案例与先例研究：从工作室资料库检索相关内容（不编造外部案例）
 */
const knowledgeService = require('./knowledgeService');

async function buildPrecedent({ userId, project, item }) {
  const raw = [project?.design_conditions, project?.site_analysis, item?.raw_input, project?.name]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
  const KEYWORDS = ['农舍', '农宅', '木瓦', '坡屋顶', '钢', '木格栅', '石材', '山地', '湖', '草原', '庭院', '现代', '乡村', '日式', '北欧', '禅', '红顶', '石屋', '两层', '住宅'];
  const found = KEYWORDS.filter((word) => raw.includes(word));
  const candidates = [...new Set([...found.slice(0, 6), '住宅', '农舍', '坡屋顶'])];
  const query = candidates.slice(0, 4).join(' ');

  const hitMap = new Map();
  for (const candidate of candidates) {
    try {
      const results = (await knowledgeService.search(userId, candidate)).results.slice(0, 6);
      for (const hit of results) {
        const prev = hitMap.get(hit.id);
        if (!prev || hit.score > prev.score) hitMap.set(hit.id, hit);
      }
    } catch {
      /* 下一个检索词 */
    }
  }
  const hits = [...hitMap.values()].sort((a, b) => b.score - a.score).slice(0, 4);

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
