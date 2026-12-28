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
const designLanguageService = require('./designLanguageService');
const { buildPrecedent } = require('./precedentService');
const { collectReferences } = require('./referenceService');
const { buildMediaPlan } = require('./mediaPlanService');
const { buildVisualBoard } = require('./visualMediaService');
const flags = require('./featureFlags');
const designBrief = require('./designBriefService');
const employeeService = require('./employeeService');
const directionService = require('./directionService');
const rbac = require('./rbacService');

const TEMPLATE = [
  { key: 'strategist', kind: 'research', title: '研究资料与约束', instruction: '梳理品牌、竞品与甲方资料，提炼 5 条可用结论。' },
  { key: 'strategist', kind: 'strategy', title: '策略主张', instruction: '给出定位、目标受众与三条品牌主张，每条不超过 20 字。' },
  { key: 'visual', kind: 'visual', title: '主视觉方向', instruction: '描述 3 张主视觉的画面方向：构图、材质、光线、色彩。' },
  { key: 'layout', kind: 'outline', title: '提案大纲', instruction: '给出提案的页序与每页一句话要点，页数不限，按内容需要组织。' },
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
async function authorizeItemRun(userId, itemId) {
  const [rows] = await db.query(
    `SELECT i.*, b.title AS brief_title, b.raw_input, b.project_id, b.direction_status
       FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE i.id = ? LIMIT 1`,
    [itemId]
  );
  if (!rows[0]) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
  if (rows[0].project_id) {
    const role = await rbac.getRole(userId, Number(rows[0].project_id));
    if (!['owner', 'editor'].includes(role)) throw Object.assign(new Error('无权执行该任务项'), { code: 'RBAC_FORBIDDEN' });
  } else if (String(rows[0].user_id) !== String(userId)) {
    throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
  }
  return rows[0];
}

async function startItem(userId, itemId) {
  const useRbac = flags.isEnabled('RBAC');
  const rows = useRbac
    ? [await authorizeItemRun(userId, itemId)]
    : (await db.query(
        `SELECT i.*, b.title AS brief_title, b.raw_input, b.project_id, b.direction_status
           FROM kbit_brief_items i
           JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE i.id = ? AND i.user_id = ? LIMIT 1`,
        [itemId, userId]
      ))[0];
  if (rows.length === 0) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
  const item = rows[0];
  // B-02：DESIGN_BRIEF 开关打开时，G1 未确认不得执行任务
  if (flags.isEnabled('DESIGN_BRIEF') && item.project_id) {
    await designBrief.assertG1(userId, item.project_id);
    // B-03：同一开关下，G2 未确认也不得深化/生成
    await directionService.assertG2(userId, item.project_id);
  }

  let agent = null;
  if (item.agent_id) {
    const [agents] = useRbac
      ? await db.query('SELECT * FROM kbit_agents WHERE id = ? LIMIT 1', [item.agent_id])
      : await db.query('SELECT * FROM kbit_agents WHERE id = ? AND user_id = ? LIMIT 1', [item.agent_id, userId]);
    agent = agents[0] || null;
  }

  const target = await chooseProvider(userId, agent);

  const systemParts = [
    agent?.system_prompt || '你是内容制作团队的一员，输出直接、可执行。',
    `任务单：${item.brief_title}`
  ];
  if (item.raw_input) systemParts.push(`甲方原文：${String(item.raw_input).slice(0, 2000)}`);

  let project = null;
  if (item.project_id) {
    const [projectRows] = useRbac
      ? await db.query('SELECT id, name, design_conditions, site_analysis, site_params, sketches_json, master_plan_url, master_plan_mime FROM kbit_studio_projects WHERE id = ? LIMIT 1', [item.project_id])
      : await db.query('SELECT id, name, design_conditions, site_analysis, site_params, sketches_json, master_plan_url, master_plan_mime FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [item.project_id, userId]);
    project = projectRows[0];
    if (project?.design_conditions) systemParts.push(`设计条件：${String(project.design_conditions).slice(0, 1500)}`);
    if (project?.site_analysis) systemParts.push(`现状地形图解读：${String(project.site_analysis).slice(0, 1200)}`);
    const projectSketches = parseJson(project?.sketches_json, []);
    if (projectSketches.length > 0) {
systemParts.push(`用户草图：\n${projectSketches.map((sketch) => `- ${sketch.name}：${String(sketch.visionText || sketch.note || '').slice(0, 300) || '待解读'}`).join('\n')}`);
    }
    if (!project?.design_conditions && !project?.site_analysis) {
      systemParts.push('注意：本项目尚未提供现状地形图或设计条件。');
    }
  }

  systemParts.push('规则：场地、规范、甲方要求等事实信息只使用已提供的内容，缺失写「资料未提供，需补充」，禁止编造；设计建议（房间面积分配、布局方案等）可以提出，但必须标注为「建议值」，并满足已知硬指标（如总建筑面积 350 平米）。如果本项目已有面积分配表，房间名称、数量与面积必须与其一致，不得另立一套。');
  const [prevItems] = useRbac
    ? await db.query(
        `SELECT title, output_json FROM kbit_brief_items WHERE brief_id = ? AND id <> ? AND status IN ('review','done') ORDER BY seq ASC`,
        [item.brief_id, itemId]
      )
    : await db.query(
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

  const params = parseParams({
    designConditions: project?.design_conditions || '',
    siteAnalysis: project?.site_analysis || '',
    siteParams: project?.site_params ? parseJson(project.site_params, null) : null,
    name: project?.name || ''
  });
  const total = params.totalArea;
  const sketches = parseJson(project?.sketches_json, []);
  params.sketches = sketches.map((sketch) => ({ url: sketch.url, name: sketch.name, note: sketch.note || '', visionText: sketch.visionText || '' }));
  params.sketchSummary = sketches.map((sketch) => `${sketch.name}：${String(sketch.visionText || sketch.note || '').slice(0, 160)}`).join('；');
  try {
    if (project?.id) {
      const [mediaRows] = useRbac
        ? await db.query('SELECT url, operation, prompt FROM kbit_project_media WHERE project_id = ? ORDER BY id DESC LIMIT 6', [project.id])
        : await db.query('SELECT url, operation, prompt FROM kbit_project_media WHERE project_id = ? AND user_id = ? ORDER BY id DESC LIMIT 6', [project.id, userId]);
      params.media = mediaRows;
    }
  } catch {
    params.media = [];
  }

  if (item.direction_status === 'proposed') {
    throw Object.assign(new Error('方向待确认：请先在任务单确认方向，再执行'), { code: 'DIRECTION_PENDING' });
  }

  const saveReview = async (inputText, kind, roleKey) => {
    let text = inputText;
    try {
      const applied = await skillService.applySkills(userId, { kind, roleKey, text });
      text = applied.text;
    } catch {
      /* 技能校验失败不影响任务产物 */
    }
    // E6：项目/公司设计语言转成验收清单，与技能校验同一范式
    try {
      const checked = await designLanguageService.applyChecklist(userId, { projectId: item.project_id || null, text });
      text = checked.text;
    } catch {
      /* 未配置设计语言或表未升级时不影响产物 */
    }
    await db.query("UPDATE kbit_brief_items SET status = 'review', output_json = ? WHERE id = ?", [JSON.stringify({ text }), itemId]);
    return { jobId: null, instant: true };
  };

  if (item.kind === 'precedent') {
    const text = await buildPrecedent({ userId, project, item });
    return saveReview(text, item.kind, agent?.key || null);
  }

  if (item.kind === 'references') {
    const text = await collectReferences({ userId, project });
    return saveReview(text, item.kind, agent?.key || null);
  }

  if (item.kind === 'mediaplan') {
    await db.query("UPDATE kbit_brief_items SET status = 'running' WHERE id = ?", [itemId]);
    try {
      const text = await buildMediaPlan({ userId, project, params });
      return saveReview(text, item.kind, agent?.key || null);
    } catch (err) {
      await db.query("UPDATE kbit_brief_items SET status = 'failed', output_json = ? WHERE id = ?", [JSON.stringify({ text: err.message || '媒体任务失败' }), itemId]);
      throw err;
    }
  }

  if (item.kind === 'visual') {
    const text = await buildVisualBoard({ userId, project, item, params });
    return saveReview(text, item.kind, agent?.key || null);
  }

  if (KINDS.has(item.kind)) {
    const structuredLocal = ['program', 'site', 'drawings', 'budget'].includes(item.kind);
    const localTemplates = String(process.env.STUDIO_TEMPLATE_TASKS_LOCAL || '').toLowerCase() === 'true' || structuredLocal;
    if (!target || localTemplates) {
      const text = buildGeneratedText(item.kind, { total, project, item, params });
      return saveReview(text, item.kind, agent?.key || null);
    }
  }
  if (!target) throw Object.assign(new Error('还没有可用的对话模型，请先在模型市场配置 Key'), { code: 'NO_MODEL' });

  const jobId = await jobRunner.createJob({
    userId,
    type: 'chat',
    providerKey: target.providerKey,
    model: target.model,
    input: {
      projectId: project?.id || null,
      useKnowledge: true,
      skillKind: item.kind,
      skillRole: agent?.key || null,
      ...(agent && employeeService.findEmployee(agent.key) ? { employeeKey: agent.key } : {}),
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
    "SELECT id, job_id FROM kbit_brief_items WHERE brief_id = ? AND status = 'running' AND job_id IS NOT NULL",
    [briefId]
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

  if (payload.projectId && flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(userId, Number(payload.projectId));
    if (!['owner', 'editor'].includes(role)) throw Object.assign(new Error('只有项目 owner/editor 可以创建任务单'), { code: 'RBAC_FORBIDDEN' });
  }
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
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = await db.query(
    `SELECT b.id, b.title, b.industry, b.status, b.deliverables_json, b.created_at,
            COUNT(i.id) AS item_count,
            SUM(CASE WHEN i.status = 'done' THEN 1 ELSE 0 END) AS done_count
       FROM kbit_briefs b
       LEFT JOIN kbit_brief_items i ON i.brief_id = b.id
      WHERE ${useRbac ? '(b.user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = b.project_id AND m.user_id = ?))' : 'b.user_id = ?'}
      GROUP BY b.id
      ORDER BY b.created_at DESC
      LIMIT 100`,
    useRbac ? [userId, userId] : [userId]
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
  const useRbac = flags.isEnabled('RBAC');
  try {
    await syncRunningItems(userId, briefId);
  } catch {
    /* 同步失败不影响读取 */
  }
  const [rows] = await db.query(
    useRbac
      ? 'SELECT b.* FROM kbit_briefs b WHERE b.id = ? AND (b.user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = b.project_id AND m.user_id = ?)) LIMIT 1'
      : 'SELECT * FROM kbit_briefs WHERE id = ? AND user_id = ? LIMIT 1',
    useRbac ? [briefId, userId, userId] : [briefId, userId]
  );
  if (rows.length === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });

  const [items] = await db.query(
    `SELECT i.*, a.name AS agent_name, a.role AS agent_role
       FROM kbit_brief_items i
       LEFT JOIN kbit_agents a ON a.id = i.agent_id
      WHERE i.brief_id = ? ${useRbac ? '' : 'AND i.user_id = ?'}
      ORDER BY i.seq ASC`,
    useRbac ? [briefId] : [briefId, userId]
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
      directionStatus: brief.direction_status || 'none',
      directionText: brief.direction_text || null,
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

async function aiPlan(userId, brief, projectId = null) {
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
      projectId: projectId || brief?.project_id || null,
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
  const useRbac = flags.isEnabled('RBAC');
  const current = await getBrief(userId, briefId);
  if (current.items.length > 0) return { ...current, planSource: 'existing' };

  const agents = await listAgents(userId);
  const byKey = new Map(agents.filter((agent) => agent.enabled).map((agent) => [agent.key, Number(agent.id)]));



  const [briefRows] = await db.query('SELECT project_id FROM kbit_briefs WHERE id = ? LIMIT 1', [briefId]);
  const projectId = briefRows[0]?.project_id || null;
  let appliedTemplate = null;
  if (projectId) {
    const [projectRows] = await db.query(
      useRbac ? 'SELECT template_key FROM kbit_studio_projects WHERE id = ? LIMIT 1' : 'SELECT template_key FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1',
      useRbac ? [projectId] : [projectId, userId]
    );
    appliedTemplate = getTemplate(projectRows[0]?.template_key);
  }

  let items = null;
  let source = 'template';
  if (appliedTemplate) {
    items = appliedTemplate.tasks.map((task) => ({ ...task, key: task.agentKey }));
    source = `template:${appliedTemplate.key}`;
  } else {
    try {
      items = await aiPlan(userId, current.brief, projectId);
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
  await db.query(
    useRbac ? "UPDATE kbit_briefs SET status = 'planned' WHERE id = ?" : "UPDATE kbit_briefs SET status = 'planned' WHERE id = ? AND user_id = ?",
    useRbac ? [briefId] : [briefId, userId]
  );

  const detail = await getBrief(userId, briefId);
  return { ...detail, planSource: source };
}

async function updateItem(userId, itemId, patch = {}) {
  const useRbac = flags.isEnabled('RBAC');
  const fields = [];
  const params = [];

  if (useRbac) {
    const [ir] = await db.query('SELECT i.user_id, i.status AS item_status, b.project_id FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE i.id = ? LIMIT 1', [itemId]);
    if (!ir[0]) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
    if (ir[0].project_id) {
      const role = await rbac.getRole(userId, Number(ir[0].project_id));
      if (!['owner', 'editor'].includes(role)) throw Object.assign(new Error('无权修改该任务项'), { code: 'RBAC_FORBIDDEN' });
      if (patch.status === 'done') throw Object.assign(new Error('任务完成需经项目审核'), { code: 'REVIEW_REQUIRED' });
      if (ir[0].item_status === 'done' && typeof patch.status === 'string') throw Object.assign(new Error('已完成任务项不可回退状态'), { code: 'VERSION_CONFLICT' });
    } else if (String(ir[0].user_id) !== String(userId)) {
      throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
    }
  }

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
  if (patch.agentId !== undefined) {
    if (patch.agentId === null || patch.agentId === '') {
      fields.push('agent_id = NULL');
    } else {
      const agentId = Number(patch.agentId);
      if (!Number.isInteger(agentId) || agentId <= 0) throw Object.assign(new Error('员工不合法'), { code: 'INVALID_AGENT' });
      let agents;
      if (useRbac) {
        const [ctx] = await db.query('SELECT b.project_id, p.user_id AS project_owner FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id LEFT JOIN kbit_studio_projects p ON p.id = b.project_id WHERE i.id = ? LIMIT 1', [itemId]);
        if (ctx[0]?.project_id) [agents] = await db.query('SELECT id FROM kbit_agents WHERE id = ? AND user_id IN (?, ?)', [agentId, userId, String(ctx[0].project_owner)]);
        else [agents] = await db.query('SELECT id FROM kbit_agents WHERE id = ? AND user_id = ? LIMIT 1', [agentId, userId]);
      } else {
        [agents] = await db.query('SELECT id FROM kbit_agents WHERE id = ? AND user_id = ? LIMIT 1', [agentId, userId]);
      }
      if (!agents[0]) throw Object.assign(new Error('员工不存在或无权访问'), { code: 'AGENT_NOT_FOUND' });
      fields.push('agent_id = ?');
      params.push(agentId);
    }
  }
  if (fields.length === 0) throw Object.assign(new Error('没有可更新的字段'), { code: 'NOTHING_TO_UPDATE' });

  let result;
  if (useRbac) {
    params.push(itemId);
    [result] = await db.query(`UPDATE kbit_brief_items SET ${fields.join(', ')} WHERE id = ?`, params);
  } else {
    params.push(itemId, userId);
    [result] = await db.query(
      `UPDATE kbit_brief_items SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
      params
    );
  }
  if (result.affectedRows === 0) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });
}

async function deleteBrief(userId, briefId) {
  const [result] = await db.query('DELETE FROM kbit_briefs WHERE id = ? AND user_id = ?', [briefId, userId]);
  if (result.affectedRows === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
  await db.query('DELETE FROM kbit_brief_items WHERE brief_id = ? AND user_id = ?', [briefId, userId]);
}


function buildDirectionText({ brief, params, project }) {
  const siteLine = String(project?.site_analysis || '').replace(/\s+/g, ' ').slice(0, 180);
  return [
    '## 方向建议（待确认）',
    '',
    `**任务**：${brief.title || '设计提案'}；总建面 ${params.totalArea}㎡，${params.floors} 层，${params.bedrooms} 卧 ${params.bathrooms} 卫，车位 ${params.cars}。`,
    `**场地**：${siteLine || '场地摘要待补充'}。`,
    `**高差**：约 ${params.levelDrop}m；建议 ±0.00 设 ${params.datum}m。`,
    `**用户草图**：${params.sketchSummary || '未提供'}。`,
    '',
    '### 两个可选方向',
    '1. **集约型**：靠北集中布置，南向庭院完整，施工简单。',
    '2. **L 型错动**：围合中央庭院，景观面更好，土方与挡墙增加。',
    '',
    '### 材料与立面',
    '钢框架 + 木格栅 + 石材基座 + 金属坡屋顶（按任务书）。',
    '',
    '### 需要你确认',
    '- 选哪个方向（1 或 2）？',
    '- 车库是否保留在东南角接现有车道？',
    '- 退界与规范口径是否按建议值先行？',
    '',
    '> 确认后任务单才会开始执行；未确认时执行会被拒绝。'
  ].join('\n');
}

async function proposeDirection(userId, briefId) {
  const [rows] = await db.query('SELECT id, title, project_id FROM kbit_briefs WHERE id = ? AND user_id = ? LIMIT 1', [briefId, userId]);
  if (!rows[0]) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
  const brief = rows[0];
  if (flags.isEnabled('DESIGN_BRIEF') && brief.project_id) {
    await designBrief.assertG1(userId, brief.project_id);
  }
  let project = null;
  let params = parseParams({});
  if (brief.project_id) {
    const [projects] = await db.query('SELECT id, name, design_conditions, site_analysis, site_params, sketches_json, master_plan_url, master_plan_mime FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [brief.project_id, userId]);
    project = projects[0] || null;
    params = parseParams({
      designConditions: project?.design_conditions || '',
      siteAnalysis: project?.site_analysis || '',
      siteParams: project?.site_params ? parseJson(project.site_params, null) : null,
      name: project?.name || ''
    });
  }
  const text = buildDirectionText({ brief, params, project });
  await db.query("UPDATE kbit_briefs SET direction_text = ?, direction_status = 'proposed' WHERE id = ? AND user_id = ?", [text, briefId, userId]);
  return { directionStatus: 'proposed', directionText: text };
}

async function decideDirection(userId, briefId, approve) {
  const status = approve ? 'approved' : 'none';
  const [result] = await db.query('UPDATE kbit_briefs SET direction_status = ? WHERE id = ? AND user_id = ?', [status, briefId, userId]);
  if (result.affectedRows === 0) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
  return { directionStatus: status };
}

async function runAll(userId, briefId) {
  const useRbac = flags.isEnabled('RBAC');
  let briefs;
  if (useRbac) {
    const [rows] = await db.query('SELECT id, project_id, direction_status, user_id FROM kbit_briefs WHERE id = ? LIMIT 1', [briefId]);
    if (!rows[0]) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
    if (rows[0].project_id) {
      const role = await rbac.getRole(userId, Number(rows[0].project_id));
      if (!['owner', 'editor'].includes(role)) throw Object.assign(new Error('无权执行该任务单'), { code: 'RBAC_FORBIDDEN' });
    } else if (String(rows[0].user_id) !== String(userId)) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
    briefs = rows;
  } else {
    [briefs] = await db.query('SELECT id, project_id, direction_status FROM kbit_briefs WHERE id = ? AND user_id = ? LIMIT 1', [briefId, userId]);
  }
  if (!briefs[0]) throw Object.assign(new Error('任务单不存在或无权访问'), { code: 'BRIEF_NOT_FOUND' });
  if (flags.isEnabled('DESIGN_BRIEF') && briefs[0].project_id) {
    await designBrief.assertG1(userId, briefs[0].project_id);
    await directionService.assertG2(userId, briefs[0].project_id);
  }
  if (briefs[0].direction_status === 'proposed') {
    throw Object.assign(new Error('方向待确认：请先确认方向，再一键执行'), { code: 'DIRECTION_PENDING' });
  }
  const [items] = useRbac
    ? await db.query("SELECT id, title FROM kbit_brief_items WHERE brief_id = ? AND status IN ('todo','failed') ORDER BY seq ASC", [briefId])
    : await db.query("SELECT id, title FROM kbit_brief_items WHERE brief_id = ? AND user_id = ? AND status IN ('todo','failed') ORDER BY seq ASC", [briefId, userId]);
  const results = [];
  for (const item of items) {
    try {
      const started = await startItem(userId, item.id);
      let status = 'done';
      if (started.jobId) {
        const job = await waitJob(started.jobId, 90000);
        await syncRunningItems(userId, briefId);
        status = job ? job.status : 'timeout';
      }
      results.push({ id: Number(item.id), title: item.title, status });
    } catch (err) {
      results.push({ id: Number(item.id), title: item.title, status: 'error', error: err.message });
    }
  }
  return { results };
}

module.exports = { createBrief, listBriefs, getBrief, planBrief, updateItem, deleteBrief, startItem, proposeDirection, decideDirection, runAll };
