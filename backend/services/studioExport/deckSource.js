/**
 * 方案册数据整理（E5）
 *
 * 职责：把调用方给的 input.deck 整理成可渲染的册子数据；
 *      给了 projectId 时，从该用户该项目的成功任务里自动收图并带上溯源。
 * 边界：只读自己的任务，不越权取项目成员的任务；不编造指标，没给就留空。
 */
const db = require('../../db');
const { toLocalFile } = require('../variantService');
const { getTheme, DEFAULT_TEMPLATE } = require('./theme');

const MAX_DIRECTIONS = 8;
const MAX_COMPARE = 4;
const MAX_PAGES = 30;

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

/** 设计语言溯源：只留名称与继承链，防止把整份规则塞进档案 */
function normalizeDesignLanguage(value) {
  if (!value || typeof value !== 'object' || !value.name) return null;
  const chain = (Array.isArray(value.chain) ? value.chain : [])
    .slice(0, 3)
    .map((item) => ({ name: String((item && item.name) || '').slice(0, 60) }))
    .filter((item) => item.name);
  return { name: String(value.name).slice(0, 60), chain };
}

/** 任务 → 溯源档案（模型/参数/参考资产/技能/设计语言/提示词） */
function traceFromRow(row) {
  const input = parseJson(row.input_json, {});
  const output = parseJson(row.output_json, {});
  const compile = output && output.compile ? output.compile : null;
  return {
    jobId: row.job_id,
    model: row.model || '',
    providerKey: row.provider_key || '',
    createdAt: row.created_at || null,
    prompt: (compile && compile.prompt) || String(input.prompt || ''),
    controlStrength: input.controlStrength != null ? Number(input.controlStrength) : null,
    references: ((compile && compile.referencePlan) || []).map((item) => ({
      role: item.role || '',
      label: item.label || '',
      delivery: item.delivery || ''
    })),
    skills: (Array.isArray(input.skills) ? input.skills : [])
      .map((item) => (typeof item === 'string' ? item : item && item.name))
      .filter(Boolean)
      .slice(0, 8),
    masked: Boolean(output && output.masked),
    designLanguage: normalizeDesignLanguage(output && output.designLanguage),
    size: input.size || input.aspectRatio || ''
  };
}

function normalizeTrace(trace) {
  const item = trace && typeof trace === 'object' ? trace : {};
  return {
    jobId: String(item.jobId || ''),
    model: String(item.model || ''),
    providerKey: String(item.providerKey || ''),
    createdAt: item.createdAt || null,
    prompt: String(item.prompt || ''),
    controlStrength: item.controlStrength != null ? Number(item.controlStrength) : null,
    references: Array.isArray(item.references) ? item.references.slice(0, 6) : [],
    skills: Array.isArray(item.skills) ? item.skills.slice(0, 8) : [],
    designLanguage: normalizeDesignLanguage(item.designLanguage),
    masked: Boolean(item.masked),
    size: String(item.size || '')
  };
}

function normalizeDirection(item, index) {
  const raw = item && typeof item === 'object' ? item : {};
  const imageUrl = String(raw.imageUrl || raw.url || '');
  if (!imageUrl) return null;
  const title = String(raw.title || '').trim() || `方向 ${index + 1}`;
  return {
    title: title.slice(0, 80),
    caption: String(raw.caption || '').replace(/\s+/g, ' ').slice(0, 120),
    material: String(raw.material || '').slice(0, 200),
    imageUrl,
    localPath: toLocalFile(imageUrl),
    trace: normalizeTrace(raw.trace)
  };
}

/** 从项目任务里收图（只取当前用户自己的） */
async function loadProjectDirections(userId, projectId, limit) {
  const [rows] = await db.query(
    `SELECT * FROM kbit_jobs
      WHERE user_id = ? AND status = 'succeeded' AND type IN ('image','video')
        AND CAST(JSON_UNQUOTE(JSON_EXTRACT(input_json, '$.projectId')) AS UNSIGNED) = ?
      ORDER BY created_at DESC LIMIT ?`,
    [userId, Number(projectId), limit]
  );
  const list = [];
  for (const row of rows) {
    const output = parseJson(row.output_json, {});
    const input = parseJson(row.input_json, {});
    const url = (output.images && output.images[0] && output.images[0].url)
      || (output.videos && output.videos[0] && output.videos[0].url)
      || '';
    if (!url) continue;
    const direction = normalizeDirection({
      title: input.label || '',
      caption: String(input.prompt || '').replace(/\s+/g, ' ').slice(0, 120),
      material: input.style || '',
      imageUrl: url,
      trace: traceFromRow(row)
    }, list.length);
    if (direction) list.push(direction);
  }
  return list;
}

function normalizeBrief(brief) {
  if (!brief) return null;
  if (typeof brief === 'string') {
    const conditions = brief.split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 12);
    return conditions.length > 0 ? { conditions, assumptions: [] } : null;
  }
  const conditions = (Array.isArray(brief.conditions) ? brief.conditions : []).map(String).filter(Boolean).slice(0, 12);
  const assumptions = (Array.isArray(brief.assumptions) ? brief.assumptions : []).map(String).filter(Boolean).slice(0, 8);
  if (conditions.length === 0 && assumptions.length === 0) return null;
  return { conditions, assumptions };
}

function normalizeMetrics(metrics) {
  return (Array.isArray(metrics) ? metrics : [])
    .map((item) => ({
      label: String(item && item.label || '').slice(0, 40),
      value: String(item && item.value || '').slice(0, 40),
      note: String(item && item.note || '').slice(0, 60)
    }))
    .filter((item) => item.label && item.value)
    .slice(0, 12);
}

function normalizeCompare(compare, directions) {
  const source = Array.isArray(compare) ? compare : (compare && Array.isArray(compare.items) ? compare.items : []);
  const items = source
    .map((item, index) => {
      const raw = item && typeof item === 'object' ? item : {};
      const imageUrl = String(raw.imageUrl || raw.url || '');
      if (!imageUrl) return null;
      return {
        caption: String(raw.caption || `方案 ${index + 1}`).slice(0, 60),
        imageUrl,
        localPath: toLocalFile(imageUrl),
        note: String(raw.note || '').slice(0, 80),
        diff: raw.diff && raw.diff.ok
          ? { pixelDiff: raw.diff.pixelDiff, structureScore: raw.diff.structureScore }
          : null
      };
    })
    .filter(Boolean)
    .slice(0, MAX_COMPARE);
  if (items.length >= 2) return items;

  // 没单独给对比数据就从方向里取前 3 个，图注沿用方向标题
  const fallback = directions.slice(0, 3).map((direction) => ({
    caption: direction.title,
    imageUrl: direction.imageUrl,
    localPath: direction.localPath,
    note: direction.caption,
    diff: null
  }));
  return fallback.length >= 2 ? fallback : null;
}

/**
 * 整理册子数据
 * @param {object} deckInput 调用方的 input.deck
 * @param {{userId?:string, templateKey?:string, title?:string}} options
 */
async function buildSpec(deckInput, options = {}) {
  const input = deckInput && typeof deckInput === 'object' ? deckInput : {};
  const theme = getTheme(options.templateKey || input.templateKey || DEFAULT_TEMPLATE);

  let directions = (Array.isArray(input.directions) ? input.directions : [])
    .map((item, index) => normalizeDirection(item, index))
    .filter(Boolean);

  if (directions.length === 0 && input.projectId && options.userId) {
    directions = await loadProjectDirections(options.userId, input.projectId, MAX_DIRECTIONS);
  }
  directions = directions.slice(0, MAX_DIRECTIONS);

  const brief = normalizeBrief(input.brief);
  const metrics = normalizeMetrics(input.metrics);
  const compare = normalizeCompare(input.compare, directions);

  const traceCount = directions.filter((item) => item.trace && (item.trace.model || item.trace.prompt)).length;
  const tracePages = traceCount > 0 ? Math.ceil(traceCount / 4) : 0;
  const pageCount = 1 + (brief ? 1 : 0) + (compare ? 1 : 0) + directions.length + (metrics ? 1 : 0) + tracePages;

  return {
    templateKey: theme.key,
    templateName: theme.name,
    title: String(options.title || input.title || '设计方案册').slice(0, 120),
    subtitle: String(input.subtitle || '').slice(0, 120),
    company: String(input.company || '').slice(0, 80),
    date: String(input.date || new Date().toISOString().slice(0, 10)),
    brief,
    metrics,
    compare,
    directions,
    tracePages,
    pageCount: Math.min(pageCount, MAX_PAGES),
    note: '视觉差异度为方案方向参考值，非几何精度，不可用于工程校核'
  };
}

module.exports = { buildSpec, traceFromRow, MAX_DIRECTIONS };
