/**
 * 任务单：创建、读取、模板化拆解、任务项状态与审核
 * 说明：P2 第一阶段先做“拆解 + 看板 + 审核”，AI 执行放下一批。
 */
const db = require('../db');
const jobRunner = require('./jobRunner');
const { chooseProvider } = require('./modelPicker');
const { getTemplate } = require('./templateService');
const { listAgents } = require('./agentService');
const { buildAreaProgram, parseTotal } = require('./areaProgramService');
const { buildPlanRelation } = require('./planRelationService');
const { buildOutline } = require('./outlineService');
const { buildMaterials } = require('./materialService');
const { buildSlides } = require('./slidesService');
const { buildGeneratedText, KINDS } = require('./generatedContentService');
const { parseParams } = require('./projectParamsService');
const skillService = require('./skillService');

const TEMPLATE = [
  { key: 'strategist', kind: 'research', title: '研究资料与约束', instruction: '梳理品牌、竞品与甲方资料，提炼 5 条可用结论。' },
  { key: 'strategist', kind: 'strategy', title: '策略主张', instruction: '给出定位、目标受众与三条品牌主张，每条不超过 20 字。' },
  { key: 'visual', kind: 'visual', title: '主视觉方向', instruction: '描述 3 张主视觉的画面方向：构图、材质、光线、色彩。' },
  { key: 'layout', kind: 'outline', title: '提案大纲', instruction: '给出 12 页提案的页序与每页一句话要点。' },
  { key: 'layout', kind: 'slides', title: '版式细化', instruction: '每页标题不超过 28 字，列出图表与配图建议。' },
  { key: 'frontend', kind: 'page', title: '落地页结构', instruction: '输出单文件 HTML 落地页的区块结构（首屏/卖点/案例/表单）。' },
  { key: 'strategist', kind: 'review', title: '审核与验收', instruction: '按验收标准逐项核对：品牌色、页数、字数、链接。' }
];

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

/** 开始执行某个任务项：按员工绑定模型建对话任务 */
async function startItem(userId, itemId) {
  const [rows] = await db.query(
    `SELECT i.*, b.title AS brief_title, b.raw_input, b.project_id
       FROM kbit_brief_items i
       JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE i.id = ? AND i.user_id = ? LIMIT 1`,
    [itemId, userId]
  );
  if (rows.length === 0) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
  const item = rows[0];

  let agent = null;
  if (item.agent_id) {
    const [agents] = await db.query('SELECT * FROM kbit_agents WHERE id = ? AND user_id = ? LIMIT 1', [item.agent_id, userId]);
    agent = agents[0] || null;
  }

  const target = await chooseProvider(userId, agent);
  if (!target) throw Object.assign(new Error('还没有可用的对话模型，请先在模型市场配置 Key'), { code: 'NO_MODEL' });

  const systemParts = [
    agent?.system_prompt || '你是内容制作团队的一员，输出直接、可执行。',
    `任务单：${item.brief_title}`
  ];
  if (item.raw_input) systemParts.push(`甲方原文：${String(item.raw_input).slice(0, 2000)}`);

  let project = null;
  if (item.project_id) {
    const [projectRows] = await db.query(
      'SELECT id, name, design_conditions, site_analysis, site_params FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1',
      [item.project_id, userId]
    );
    project = projectRows[0];
    if (project?.design_conditions) systemParts.push(`设计条件：${String(project.design_conditions).slice(0, 1500)}`);
    if (project?.site_analysis) systemParts.push(`现状地形图解读：${String(project.site_analysis).slice(0, 1200)}`);
    if (!project?.design_conditions && !project?.site_analysis) {
      systemParts.push('注意：本项目尚未提供现状地形图或设计条件。');
    }
  }

  systemParts.push('规则：场地、规范、甲方要求等事实信息只使用已提供的内容，缺失写「资料未提供，需补充」，禁止编造；设计建议（房间面积分配、布局方案等）可以提出，但必须标注为「建议值」，并满足已知硬指标（如总建筑面积 350 平米）。如果本项目已有面积分配表，房间名称、数量与面积必须与其一致，不得另立一套。');
  const [prevItems] = await db.query(
    `SELECT title, output_json FROM kbit_brief_items WHERE brief_id = ? AND user_id = ? AND id <> ? AND status IN ('review','done') ORDER BY seq ASC`,
    [item.brief_id, userId, itemId]
  );
  if (prevItems.length > 0) {
    const context = prevItems
      .map((row) => {
        const text = parseJson(row.output_json, {}).text || '';
        return `- ${row.title}：${String(text).replace(/\s+/g, ' ').slice(0, 350)}`;
      })
      .join('\n');
    systemParts.push(`本项目已完成的内容（保持一致）：\n${context}`);
  }

  if (KINDS.has(item.kind)) {
    const params = parseParams({
      designConditions: project?.design_conditions || '',
      siteAnalysis: project?.site_analysis || '',
      siteParams: project?.site_params ? parseJson(project.site_params, null) : null,
      name: project?.name || ''
    });
    const total = params.totalArea;
    let text = buildGeneratedText(item.kind, { total, project, item, params });
    try {
      const applied = await skillService.applySkills(userId, {
        kind: item.kind,
        roleKey: agent?.key || null,
        text
      });
      text = applied.text;
    } catch {
      /* 技能校验失败不影响任务产物 */
    }
    await db.query("UPDATE kbit_brief_items SET status = 'review', output_json = ? WHERE id = ?", [JSON.stringify({ text }), itemId]);
    return { jobId: null, instant: true };
  }

  const jobId = await jobRunner.createJob({
    userId,
    type: 'chat',
    providerKey: target.providerKey,
    model: target.model,
    input: {
      useKnowledge: true,
      skillKind: item.kind,
      skillRole: agent?.key || null,
      messages: [
        { role: 'system', content: systemParts.join('\n\n') },
        { role: 'user', content: item.instruction || item.title }
      ],
      temperature: 0.6,
      maxTokens: 4096
    }
  });

  await db.query("UPDATE kbit_brief_items SET status = 'running', job_id = ? WHERE id = ?", [jobId, itemId]);
  return { jobId };
}

/** 把执行中的任务项与任务表对齐：成功 → 待审核，失败 → 失败 */
async function syncRunningItems(userId, briefId) {
  const [items] = await db.query(
    "SELECT id, job_id FROM kbit_brief_items WHERE brief_id = ? AND user_id = ? AND status = 'running' AND job_id IS NOT NULL",
    [briefId, userId]
  );

  for (const item of items) {
    try {
      const job = await jobRunner.getJob(item.job_id);
      if (!job) continue;
      if (job.status === 'succeeded') {
        const output = parseJson(job.output_json, {});
        await db.query(
          "UPDATE kbit_brief_items SET status = 'review', output_json = ? WHERE id = ?",
          [JSON.stringify({ text: output.text || '' }), item.id]
        );
      } else if (job.status === 'failed' || job.status === 'cancelled') {
        await db.query(
          "UPDATE kbit_brief_items SET status = 'failed', output_json = ? WHERE id = ?",
          [JSON.stringify({ error: job.error_message || '任务失败' }), item.id]
        );
      }
    } catch {
      /* 同步失败忽略，下次再试 */
    }
  }
}

async function createBrief(userId, payload = {}) {
  const title = String(payload.title || '').trim().slice(0, 200);
  if (!title) throw Object.assign(new Error('请填写任务单标题'), { code: 'TITLE_REQUIRED' });

  const deliverables = Array.isArray(payload.deliverables) && payload.deliverables.length
    ? payload.deliverables
    : ['pptx', 'html'];

  const [result] = await db.query(
    `INSERT INTO kbit_briefs (user_id, project_id, title, raw_input, industry, deliverables_json, constraints_json, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [
      userId,
      payload.projectId || null,
      title,
      String(payload.rawInput || '').slice(0, 20000),
      String(payload.industry || '').slice(0, 64) || null,
      JSON.stringify(deliverables),
      JSON.stringify(Array.isArray(payload.constraints) ? payload.constraints : [])
    ]
  );
  return { id: Number(result.insertId) };
}

async function listBriefs(userId) {
  const [rows] = await db.query(
    `SELECT b.id, b.title, b.industry, b.status, b.deliverables_json, b.created_at,
            COUNT(i.id) AS item_count,
            SUM(CASE WHEN i.status = 'done' THEN 1 ELSE 0 END) AS done_count
       FROM kbit_briefs b
       LEFT JOIN kbit_brief_items i ON i.brief_id = b.id
      WHERE b.user_id = ?
      GROUP BY b.id
      ORDER BY b.created_at DESC
      LIMIT 100`,
    [userId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    title: row.title,
    industry: row.industry,
    status: row.status,
    deliverables: parseJson(row.deliverables_json, []),
    itemCount: Number(row.item_count) || 0,
    doneCount: Number(row.done_count) || 0,
    createdAt: row.created_at
  }));
}

async function getBrief(userId, briefId) {
  try {
    await syncRunningItems(userId, briefId);
  } catch {
    /* 同步失败不影响读取 */
  }
  const [rows] = await db.query(
    'SELECT * FROM kbit_briefs WHERE id = ? AND user_id = ? LIMIT 1',
    [briefId, userId]
  );
  if (rows.length === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });

  const [items] = await db.query(
    `SELECT i.*, a.name AS agent_name, a.role AS agent_role
       FROM kbit_brief_items i
       LEFT JOIN kbit_agents a ON a.id = i.agent_id
      WHERE i.brief_id = ? AND i.user_id = ?
      ORDER BY i.seq ASC`,
    [briefId, userId]
  );

  const brief = rows[0];
  return {
    brief: {
      id: Number(brief.id),
      title: brief.title,
      rawInput: brief.raw_input,
      industry: brief.industry,
      status: brief.status,
      deliverables: parseJson(brief.deliverables_json, []),
      constraints: parseJson(brief.constraints_json, []),
      createdAt: brief.created_at
    },
    items: items.map((item) => ({
      id: Number(item.id),
      seq: Number(item.seq),
      kind: item.kind,
      title: item.title,
      instruction: item.instruction,
      agentId: item.agent_id ? Number(item.agent_id) : null,
      agentName: item.agent_name || null,
      agentRole: item.agent_role || null,
      status: item.status,
      reviewStatus: item.review_status,
      jobId: item.job_id,
      output: parseJson(item.output_json, null)?.text || null,
      itemError: parseJson(item.output_json, null)?.error || null,
      updatedAt: item.updated_at
    }))
  };
}

async function waitJob(jobId, timeoutMs = 60000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const job = await jobRunner.getJob(jobId);
    if (!job) return null;
    if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled') return job;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return null;
}

function parsePlan(text) {
  const raw = String(text || '').replace(/```json|```/gi, '').trim();
  const objectStart = raw.indexOf('{');
  const objectEnd = raw.lastIndexOf('}');
  const arrayStart = raw.indexOf('[');
  const arrayEnd = raw.lastIndexOf(']');

  let data = null;
  try {
    if (objectStart >= 0 && objectEnd > objectStart) data = JSON.parse(raw.slice(objectStart, objectEnd + 1));
    else if (arrayStart >= 0 && arrayEnd > arrayStart) data = JSON.parse(raw.slice(arrayStart, arrayEnd + 1));
  } catch {
    return [];
  }

  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return list
    .map((item) => ({
      key: String(item?.agent || item?.role || '').trim(),
      title: String(item?.title || '').trim().slice(0, 200),
      instruction: String(item?.instruction || '').trim().slice(0, 2000),
      kind: String(item?.kind || 'task').trim().slice(0, 32) || 'task'
    }))
    .filter((item) => item.title)
    .slice(0, 12);
}

async function aiPlan(userId, brief) {
  const target = await chooseProvider(userId, null);
  if (!target) return null;

  const deliverables = Array.isArray(brief.deliverables) && brief.deliverables.length
    ? brief.deliverables.join('、')
    : 'pptx、html';

  const instruction = [
    '把下面的需求拆成 6–10 个可执行任务项，交给不同角色。',
    '角色 key 只能从：strategist（策略）、visual（视觉）、storyboard（分镜）、layout（版式）、frontend（前端）里选。',
    '只输出 JSON，不要解释，格式：',
    '{"items":[{"title":"任务标题","instruction":"一句可执行的要求","agent":"strategist","kind":"research"}]}',
    `任务单：${brief.title}`,
    brief.industry ? `行业：${brief.industry}` : '',
    `交付物：${deliverables}`,
    brief.rawInput ? `甲方原文：${String(brief.rawInput).slice(0, 4000)}` : ''
  ].filter(Boolean).join('\n');

  const jobId = await jobRunner.createJob({
    userId,
    type: 'chat',
    providerKey: target.providerKey,
    model: target.model,
    input: {
      useKnowledge: true,
      jsonMode: true,
      temperature: 0.4,
      maxTokens: 1500,
      messages: [
        { role: 'system', content: '你是制作总监，擅长把模糊需求拆成可执行的分工。只输出 JSON。' },
        { role: 'user', content: instruction }
      ]
    }
  });

  const job = await waitJob(jobId, 60000);
  if (!job || job.status !== 'succeeded') return null;
  const output = parseJson(job.output_json, {});
  const items = parsePlan(output.text);
  return items.length > 0 ? items : null;
}

/** 拆解：优先 AI，失败回落固定模板；已有任务项时直接返回 */
async function planBrief(userId, briefId) {
  const current = await getBrief(userId, briefId);
  if (current.items.length > 0) return { ...current, planSource: 'existing' };

  const agents = await listAgents(userId);
  const byKey = new Map(agents.filter((agent) => agent.enabled).map((agent) => [agent.key, Number(agent.id)]));



  const [briefRows] = await db.query('SELECT project_id FROM kbit_briefs WHERE id = ? AND user_id = ? LIMIT 1', [briefId, userId]);
  const projectId = briefRows[0]?.project_id || null;
  let appliedTemplate = null;
  if (projectId) {
    const [projectRows] = await db.query('SELECT template_key FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
    appliedTemplate = getTemplate(projectRows[0]?.template_key);
  }

  let items = null;
  let source = 'template';
  if (appliedTemplate) {
    items = appliedTemplate.tasks.map((task) => ({ ...task, key: task.agentKey }));
    source = `template:${appliedTemplate.key}`;
  } else {
    try {
      items = await aiPlan(userId, current.brief);
      if (items && items.length > 0) source = 'ai';
    } catch (err) {
      console.warn('[Brief] AI 拆解失败，回落模板:', err.message);
    }
  }
  const list = items && items.length > 0 ? items : TEMPLATE;
  const values = list.map((item, index) => [
    briefId,
    userId,
    index + 1,
    item.kind || 'task',
    item.title,
    item.instruction || '',
    byKey.get(item.key) || null,
    'todo',
    'none'
  ]);

  await db.query(
    `INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, agent_id, status, review_status)
     VALUES ?`,
    [values]
  );
  await db.query("UPDATE kbit_briefs SET status = 'planned' WHERE id = ? AND user_id = ?", [briefId, userId]);

  const detail = await getBrief(userId, briefId);
  return { ...detail, planSource: source };
}

async function updateItem(userId, itemId, patch = {}) {
  const fields = [];
  const params = [];

  if (typeof patch.status === 'string') {
    const allowed = ['todo', 'running', 'review', 'done', 'failed'];
    if (!allowed.includes(patch.status)) throw Object.assign(new Error('状态不合法'), { code: 'INVALID_STATUS' });
    fields.push('status = ?');
    params.push(patch.status);
  }
  if (typeof patch.reviewStatus === 'string') {
    const allowed = ['none', 'passed', 'rejected'];
    if (!allowed.includes(patch.reviewStatus)) throw Object.assign(new Error('审核状态不合法'), { code: 'INVALID_REVIEW' });
    fields.push('review_status = ?');
    params.push(patch.reviewStatus);
  }
  if (fields.length === 0) throw Object.assign(new Error('没有可更新的字段'), { code: 'NOTHING_TO_UPDATE' });

  params.push(itemId, userId);
  const [result] = await db.query(
    `UPDATE kbit_brief_items SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  if (result.affectedRows === 0) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
}

async function deleteBrief(userId, briefId) {
  const [result] = await db.query('DELETE FROM kbit_briefs WHERE id = ? AND user_id = ?', [briefId, userId]);
  if (result.affectedRows === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
  await db.query('DELETE FROM kbit_brief_items WHERE brief_id = ? AND user_id = ?', [briefId, userId]);
}

module.exports = { createBrief, listBriefs, getBrief, planBrief, updateItem, deleteBrief, startItem };
