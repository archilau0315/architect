/**
 * 知识库：文本导入 → 切分 → 关键词检索 → 技能开关
 * 说明：支持 txt/md/html/json/csv 纯文本与 pdf/docx 抽文本；扫描件（图片型 PDF）暂不识别。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const skillService = require('./skillService');
const flags = require('./featureFlags');
const rbac = require('./rbacService');
const { STUDIO_DIR } = require('./studioAssets');

const MAX_BYTES = 10 * 1024 * 1024;
const CHUNK_SIZE = 900;
const CHUNK_OVERLAP = 120;
const MAX_CHUNKS = 500;

function bad(code, message) {
  return Object.assign(new Error(message), { code });
}

function normalizeText(content) {
  return String(content || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 按段落优先、定长兜底切块 */
function chunkText(content) {
  const text = normalizeText(content);
  if (!text) return [];

  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let buffer = '';

  const flush = () => {
    if (buffer.trim()) chunks.push(buffer.trim());
    buffer = '';
  };

  for (const paragraph of paragraphs) {
    if (paragraph.length > CHUNK_SIZE) {
      flush();
      for (let i = 0; i < paragraph.length && chunks.length < MAX_CHUNKS; i += CHUNK_SIZE - CHUNK_OVERLAP) {
        chunks.push(paragraph.slice(i, i + CHUNK_SIZE));
      }
      continue;
    }
    if ((buffer + '\n\n' + paragraph).length > CHUNK_SIZE) {
      flush();
      buffer = paragraph;
    } else {
      buffer = buffer ? `${buffer}\n\n${paragraph}` : paragraph;
    }
    if (chunks.length >= MAX_CHUNKS) break;
  }
  flush();

  return chunks.slice(0, MAX_CHUNKS).filter((c) => c.length >= 20);
}

/** pdf-parse 惰性加载：服务器没装依赖时给出可操作提示，而不是一句 Cannot find module */
let pdfParser = null;
function loadPdfParser() {
  if (pdfParser) return pdfParser;
  try {
    pdfParser = require('pdf-parse');
  } catch (err) {
    throw bad('PDF_PARSER_MISSING', '服务器未安装 PDF 解析组件，请在服务器执行 npm i pdf-parse 后重启服务');
  }
  return pdfParser;
}

async function extractText(buffer, filename) {
  const ext = String(filename || '').toLowerCase().split('.').pop();

  if (ext === 'pdf') {
    const data = await loadPdfParser()(buffer);
    return { text: String(data.text || ''), pages: Number(data.numpages) || 0 };
  }

  if (ext === 'docx') {
    const mammoth = require('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    return { text: String(result.value || ''), pages: 0 };
  }

  const raw = buffer.toString('utf8');
  if (ext === 'html' || ext === 'htm') {
    return {
      text: raw
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&'),
      pages: 0
    };
  }
  return { text: raw, pages: 0 };
}

async function ingestFile({ userId, projectId = null, buffer, filename, mime = null, grantId = null }) {
  const ext = String(filename || '').toLowerCase().split('.').pop();
  const supported = ['pdf', 'docx', 'txt', 'md', 'markdown', 'html', 'htm', 'json', 'csv'];
  if (!supported.includes(ext)) {
    throw bad('UNSUPPORTED_FILE', '暂不支持该格式（支持 pdf / docx / txt / md / html / json / csv）');
  }
  if (!buffer || buffer.length === 0) throw bad('CONTENT_REQUIRED', '文件为空');

  let text = '';
  let pages = 0;
  try {
    const parsed = await extractText(buffer, filename);
    text = parsed.text;
    pages = parsed.pages;
  } catch (err) {
    if (err.code === 'PDF_PARSER_MISSING') throw err;
    throw bad('PARSE_FAILED', `解析失败：${String(err.message || '').slice(0, 120)}`);
  }

  const chars = String(text).trim().length;
  if (!chars) {
    throw bad('EMPTY_DOCUMENT', '没有解析出文本，可能是扫描件或加密文件');
  }
  if (pages > 0 && chars < 50) {
    throw bad('EMPTY_DOCUMENT', `只解析出 ${chars} 个字符（共 ${pages} 页），疑似扫描件，需要 OCR 才能识别`);
  }

  const result = await ingestText({ userId, projectId, name: filename, kind: 'file', mime, content: text, grantId });
  return { ...result, pages, chars };
}

async function ingestText({ userId, projectId = null, name, kind = 'file', mime = null, content, grantId = null }) {
  const text = normalizeText(content);
  if (!text) throw bad('CONTENT_REQUIRED', '内容为空');
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > MAX_BYTES) throw bad('CONTENT_TOO_LARGE', '单个文件不能超过 10MB');

  const hash = crypto.createHash('sha256').update(text).digest('hex');
  // 去重按「用户 + 项目 + 内容」：同一份文件导进另一个项目时应当新建，而不是静默复用旧记录
  const [dup] = await db.query(
    'SELECT id FROM kbit_knowledge_sources WHERE user_id = ? AND content_hash = ? AND (project_id <=> ?) LIMIT 1',
    [userId, hash, projectId || null]
  );
  if (dup.length > 0) {
    if (grantId) {
      await db.query('UPDATE kbit_knowledge_sources SET grant_id = COALESCE(grant_id, ?) WHERE id = ?', [grantId, dup[0].id]);
    }
    return { id: Number(dup[0].id), duplicate: true, chunkCount: null };
  }

  const [result] = await db.query(
    `INSERT INTO kbit_knowledge_sources (user_id, project_id, grant_id, name, kind, mime, size_bytes, content_hash, status, chunk_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', 0)`,
    [userId, projectId, grantId || null, String(name || '未命名').slice(0, 255), kind, mime, bytes, hash]
  );
  const sourceId = result.insertId;

  const chunks = chunkText(text);
  if (chunks.length > 0) {
    const values = chunks.map((chunk, index) => [sourceId, userId, index, chunk, Math.round(chunk.length / 2)]);
    await db.query(
      'INSERT INTO kbit_knowledge_chunks (source_id, user_id, seq, content, tokens) VALUES ?',
      [values]
    );
  }

  await db.query('UPDATE kbit_knowledge_sources SET chunk_count = ? WHERE id = ?', [chunks.length, sourceId]);
  return { id: Number(sourceId), duplicate: false, chunkCount: chunks.length };
}

async function listSources(userId, projectId = null) {
  const useRbac = flags.isEnabled('RBAC');
  const params = useRbac ? [userId, userId] : [userId];
  let sql = `SELECT s.id, s.name, s.kind, s.mime, s.size_bytes, s.status, s.error, s.chunk_count, s.created_at, s.grant_id, g.status AS grant_status
               FROM kbit_knowledge_sources s
               LEFT JOIN kbit_source_grants g ON g.id = s.grant_id
              WHERE ${useRbac ? '(s.user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = s.project_id AND m.user_id = ?))' : 's.user_id = ?'}`;
  if (flags.isEnabled('SOURCE_GRANTS')) {
    sql += " AND (s.grant_id IS NULL OR g.status = 'active')";
  }
  if (projectId) {
    sql += ' AND s.project_id = ?';
    params.push(projectId);
  }
  sql += ' ORDER BY s.created_at DESC LIMIT 200';
  const [rows] = await db.query(sql, params);
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    kind: row.kind,
    mime: row.mime,
    sizeBytes: Number(row.size_bytes) || 0,
    status: row.status,
    error: row.error,
    chunkCount: Number(row.chunk_count) || 0,
    createdAt: row.created_at,
    grantId: row.grant_id ? Number(row.grant_id) : null,
    grantStatus: row.grant_status || null
  }));
}

async function getSource(userId, sourceId) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_knowledge_sources WHERE id = ? LIMIT 1', [sourceId])
    : await db.query('SELECT * FROM kbit_knowledge_sources WHERE id = ? AND user_id = ? LIMIT 1', [sourceId, userId]);
  if (rows.length === 0) throw bad('SOURCE_NOT_FOUND', '来源不存在或无权访问');
  if (useRbac) {
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!role) throw bad('SOURCE_NOT_FOUND', '来源不存在或无权访问');
    } else if (String(rows[0].user_id) !== String(userId)) throw bad('SOURCE_NOT_FOUND', '来源不存在或无权访问');
  }
  if (flags.isEnabled('SOURCE_GRANTS') && rows[0].grant_id) {
    const [grantRows] = await db.query('SELECT status FROM kbit_source_grants WHERE id = ? LIMIT 1', [rows[0].grant_id]);
    if (!grantRows[0] || grantRows[0].status !== 'active') throw bad('SOURCE_NOT_FOUND', '来源授权已撤销或不可用');
  }
  const [chunks] = await db.query('SELECT id, seq, content, tokens FROM kbit_knowledge_chunks WHERE source_id = ? ORDER BY seq ASC LIMIT 50', [sourceId]);
  const [assets] = useRbac
    ? await db.query('SELECT id, name, mime, size_bytes, caption FROM kbit_knowledge_assets WHERE source_id = ? ORDER BY id ASC LIMIT 60', [sourceId])
    : await db.query('SELECT id, name, mime, size_bytes, caption FROM kbit_knowledge_assets WHERE source_id = ? AND user_id = ? ORDER BY id ASC LIMIT 60', [sourceId, userId]);
  return {
    source: { id: Number(rows[0].id), name: rows[0].name, kind: rows[0].kind, status: rows[0].status, sizeBytes: Number(rows[0].size_bytes) || 0, chunkCount: Number(rows[0].chunk_count) || 0, createdAt: rows[0].created_at },
    chunks: chunks.map((row) => ({ id: Number(row.id), seq: Number(row.seq), content: row.content, tokens: Number(row.tokens) || 0 })),
    assets: assets.map((row) => ({ id: Number(row.id), name: row.name, mime: row.mime, sizeBytes: Number(row.size_bytes) || 0, caption: row.caption }))
  };
}

async function getAsset(userId, assetId) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const [rows] = await db.query(
      'SELECT a.id, a.user_id, a.path, a.name, a.mime, a.size_bytes, s.project_id FROM kbit_knowledge_assets a JOIN kbit_knowledge_sources s ON s.id = a.source_id WHERE a.id = ? LIMIT 1',
      [assetId]
    );
    if (!rows[0]) throw bad('ASSET_NOT_FOUND', '图片不存在或无权访问');
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!role) throw bad('ASSET_NOT_FOUND', '图片不存在或无权访问');
    } else if (String(rows[0].user_id) !== String(userId)) throw bad('ASSET_NOT_FOUND', '图片不存在或无权访问');
    return rows[0];
  }
  const [rows] = await db.query('SELECT id, user_id, path, name, mime, size_bytes FROM kbit_knowledge_assets WHERE id = ? AND user_id = ? LIMIT 1', [assetId, userId]);
  if (rows.length === 0) throw bad('ASSET_NOT_FOUND', '图片不存在或无权访问');
  return rows[0];
}

async function deleteSource(userId, sourceId) {
  const [result] = await db.query(
    'DELETE FROM kbit_knowledge_sources WHERE id = ? AND user_id = ?',
    [sourceId, userId]
  );
  if (result.affectedRows === 0) throw bad('SOURCE_NOT_FOUND', '来源不存在或无权访问');
  await db.query('DELETE FROM kbit_knowledge_chunks WHERE source_id = ? AND user_id = ?', [sourceId, userId]);
  // 连带删除图片资产，否则参考图挑选会捞到已删除来源的孤儿图；
  // 物理文件只清 uploads/studio 内（上传图），外部目录引用的图不动
  const [assets] = await db.query('SELECT path FROM kbit_knowledge_assets WHERE source_id = ? AND user_id = ?', [sourceId, userId]);
  await db.query('DELETE FROM kbit_knowledge_assets WHERE source_id = ? AND user_id = ?', [sourceId, userId]);
  for (const asset of assets) {
    const abs = path.resolve(String(asset.path || ''));
    if (abs.startsWith(STUDIO_DIR + path.sep)) {
      try { fs.unlinkSync(abs); } catch { /* 文件已不存在 */ }
    }
  }
}

/** 关键词检索：命中次数 + 标题加权，返回片段与出处 */
async function search(userId, query, projectId = null) {
  const q = String(query || '').trim();
  if (!q) throw bad('QUERY_REQUIRED', '请输入检索词');
  if (q.length > 100) throw bad('QUERY_TOO_LONG', '检索词过长');

  const tokens = q.split(/[\s,，、;；/]+/).map((t) => t.trim()).filter((t) => t.length >= 2).slice(0, 6);
  const terms = tokens.length > 0 ? tokens : [q];
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac && projectId) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw bad('SOURCE_NOT_FOUND', '来源不存在或无权访问');
  }
  const params = useRbac ? [userId, userId] : [userId];
  let sql = `SELECT c.id, c.source_id, c.content, c.seq, s.name AS source_name
               FROM kbit_knowledge_chunks c
               JOIN kbit_knowledge_sources s ON s.id = c.source_id
               LEFT JOIN kbit_source_grants g ON g.id = s.grant_id
              WHERE ${useRbac ? '(c.user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = s.project_id AND m.user_id = ?))' : 'c.user_id = ?'} AND (${terms.map(() => 'c.content LIKE ?').join(' OR ')})`;
  terms.forEach((term) => params.push(`%${term.replace(/[%_]/g, '')}%`));
  if (flags.isEnabled('SOURCE_GRANTS')) {
    sql += " AND (s.grant_id IS NULL OR g.status = 'active')";
  }
  if (projectId) {
    sql += ' AND s.project_id = ?';
    params.push(projectId);
  }
  sql += ' LIMIT 120';

  const [rows] = await db.query(sql, params);
  const lowers = terms.map((term) => term.toLowerCase());

  const scored = rows
    .map((row) => {
      const content = String(row.content);
      const haystack = content.toLowerCase();
      const hits = lowers.reduce((sum, term) => sum + (haystack.split(term).length - 1), 0);
      const name = String(row.source_name).toLowerCase();
      const titleHit = lowers.reduce((sum, term) => sum + (name.includes(term) ? 3 : 0), 0);
      return {
        id: Number(row.id),
        sourceId: Number(row.source_id),
        sourceName: row.source_name,
        seq: Number(row.seq),
        content,
        score: hits + titleHit,
        citation: { sourceId: Number(row.source_id), sourceName: row.source_name, chunkId: Number(row.id), seq: Number(row.seq) }
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  return { query: q, results: scored };
}

async function listSkills(userId) {
  const [rows] = await db.query(
    'SELECT id, name, kind, content, enabled, updated_at FROM kbit_knowledge_skills WHERE user_id = ? ORDER BY updated_at DESC',
    [userId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    kind: row.kind,
    content: row.content,
    enabled: row.enabled !== 0,
    updatedAt: row.updated_at
  }));
}

async function createSkill(userId, { name, kind = 'style', content }) {
  const title = String(name || '').trim().slice(0, 200);
  const body = String(content || '').trim();
  if (!title) throw bad('NAME_REQUIRED', '请填写技能名称');
  if (!body) throw bad('CONTENT_REQUIRED', '请填写技能内容');
  const kinds = ['style', 'checklist', 'template', 'fact'];
  const safeKind = kinds.includes(kind) ? kind : 'style';

  const [result] = await db.query(
    'INSERT INTO kbit_knowledge_skills (user_id, name, kind, content, enabled) VALUES (?, ?, ?, ?, 1)',
    [userId, title, safeKind, body.slice(0, 20000)]
  );
  return { id: Number(result.insertId) };
}

async function updateSkill(userId, skillId, patch = {}) {
  const fields = [];
  const params = [];
  if (typeof patch.enabled === 'boolean') {
    fields.push('enabled = ?');
    params.push(patch.enabled ? 1 : 0);
  }
  if (typeof patch.name === 'string' && patch.name.trim()) {
    fields.push('name = ?');
    params.push(patch.name.trim().slice(0, 200));
  }
  if (typeof patch.content === 'string' && patch.content.trim()) {
    fields.push('content = ?');
    params.push(patch.content.trim().slice(0, 20000));
  }
  if (fields.length === 0) throw bad('NOTHING_TO_UPDATE', '没有可更新的字段');

  params.push(skillId, userId);
  const [result] = await db.query(
    `UPDATE kbit_knowledge_skills SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  if (result.affectedRows === 0) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
}

async function deleteSkill(userId, skillId) {
  const [result] = await db.query(
    'DELETE FROM kbit_knowledge_skills WHERE id = ? AND user_id = ?',
    [skillId, userId]
  );
  if (result.affectedRows === 0) throw bad('SKILL_NOT_FOUND', '技能不存在或无权访问');
}

/**
 * 注入档位：按任务用途决定「取哪些技能、留多少字、放 system 还是放 prompt」。
 * 说明：ppt/html 的 job 类型本身不调模型，所以这里没有它们的位置。
 */
const PROFILE_RULES = {
  chat: { maxChars: 4000, skillKinds: null, limit: 4, inline: false },
  ppt: { maxChars: 2000, skillKinds: ['template', 'style'], limit: 2, inline: false },
  html: { maxChars: 3000, skillKinds: ['template', 'style'], limit: 3, inline: false },
  image: { maxChars: 800, skillKinds: ['style', 'fact'], limit: 2, inline: true },
  video: { maxChars: 600, skillKinds: ['style'], limit: 2, inline: true }
};

function compact(text, max) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * 按用途生成上下文。
 * @param {object} options profile=chat|ppt|html|image|video；inline=true 时输出可直接拼接的短句
 */
async function buildTaskContext(userId, { profile = 'chat', query = '', kind = null, roleKey = null, limit = null } = {}) {
  const rule = PROFILE_RULES[profile] || PROFILE_RULES.chat;
  const hitLimit = Number.isFinite(limit) ? limit : rule.limit;

  let skills = [];
  try {
    skills = await skillService.listSkillsForTask(userId, { kind, roleKey });
  } catch {
    skills = [];
  }
  if (rule.skillKinds) skills = skills.filter((skill) => rule.skillKinds.includes(skill.kind));
  skills = skills.slice(0, 6);

  let hits = [];
  const q = String(query || '').trim();
  if (q) {
    try {
      hits = (await search(userId, q.slice(0, 100))).results.slice(0, hitLimit);
    } catch {
      hits = [];
    }
  }

  const parts = [];
  if (rule.inline) {
    // 出图/出片：压成一段风格与材质描述，避免指令体被当成画面内容
    const styleLines = skills.map((skill) => compact(skill.content, 200)).filter(Boolean);
    const factLines = hits.map((hit) => compact(hit.content, 160)).filter(Boolean);
    if (styleLines.length > 0) parts.push(`风格与材质：${styleLines.join('；')}`);
    if (factLines.length > 0) parts.push(`参考资料要点：${factLines.join('；')}`);
  } else {
    if (skills.length > 0) {
      parts.push('【技能与约束】');
      skills.forEach((skill) => {
        const rules = (skill.rules || []).map((rule) => rule.message || '').filter(Boolean).join('；');
        parts.push(`- ${skill.name}：${String(skill.content).slice(0, 300)}${rules ? `（校验：${rules}）` : ''}`);
      });
    }
    if (hits.length > 0) {
      parts.push('【资料片段】');
      hits.forEach((hit) => {
        parts.push(`- [${hit.sourceName} #${Number(hit.seq) + 1}] ${compact(hit.content, 500)}`);
      });
    }
  }

  const text = parts.join('\n').slice(0, rule.maxChars);
  const citations = hits.map((hit) => ({
    sourceId: hit.sourceId,
    sourceName: hit.sourceName,
    chunkId: hit.id,
    seq: hit.seq,
    score: hit.score
  }));
  const skillRefs = skills.map((skill) => {
    let reason = '通用已发布技能';
    if (skill.triggerKind && skill.triggerKind === kind) reason = `任务类型 ${kind}`;
    else if (skill.roleKey && roleKey && skill.roleKey === roleKey) reason = `角色 ${roleKey}`;
    return { id: skill.id, name: skill.name, version: skill.version || 1, reason };
  });
  return { profile, text, skillCount: skills.length, hitCount: hits.length, citations, skills: skillRefs };
}

/**
 * 生成上下文：启用的技能 + 与提示词相关的资料片段。
 * 任何一步失败都返回空上下文，不影响生成。
 */
async function buildContext(userId, query, { limit = 4, kind = null, roleKey = null } = {}) {
  return buildTaskContext(userId, { profile: 'chat', query, kind, roleKey, limit });
}

module.exports = {
  ingestText,
  ingestFile,
  listSources,
  getSource,
  getAsset,
  deleteSource,
  search,
  listSkills,
  createSkill,
  updateSkill,
  deleteSkill,
  buildContext,
  buildTaskContext,
  chunkText
};

// 技能 CRUD 统一委托 skillService
module.exports.listSkills = skillService.listSkills;
module.exports.createSkill = skillService.createSkill;
module.exports.updateSkill = skillService.updateSkill;
module.exports.deleteSkill = skillService.deleteSkill;
module.exports.ensureDefaults = skillService.ensureDefaults;
