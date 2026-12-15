/**
 * P15：Studio 外部 Skill / Agent API
 * 挂载：/api/studio-api
 * 鉴权：X-Studio-Api-Key（或 Authorization: Bearer）；Token 管理用 Studio 会话
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireStudioUser } = require('../services/studioAuth');
const apiAuth = require('../services/studioApiAuth');
const projects = require('../services/projectsService');
const briefs = require('../services/briefService');
const deliverables = require('../services/deliverableService');
const media = require('../services/mediaService');
const { generateVideo } = require('../services/videoService');
const { generateAudio, MOODS } = require('../services/audioService');
const { VIDEO_SHOTS } = require('../services/storyboardService');
const { unitPrices } = require('../services/budgetService');
const { listTemplates } = require('../services/templateService');
const { assertAllowed } = require('../services/knowledgeImportService');

const NOT_FOUND = new Set(['PROJECT_NOT_FOUND', 'BRIEF_NOT_FOUND', 'ITEM_NOT_FOUND', 'JOB_NOT_FOUND']);
const STATUS = { MEDIA_QUOTA_EXCEEDED: 429, DIRECTION_PENDING: 409, NO_MODEL: 400, STUDIO_API_KEY_REQUIRED: 401, STUDIO_API_KEY_INVALID: 401 };

function handle(res, err, fallback) {
  const code = err.code || 'API_ERROR';
  const status = STATUS[code] || (NOT_FOUND.has(code) ? 404 : 500);
  const message = status >= 500 && !err.message ? fallback : err.message || fallback;
  res.status(status).json({ error: { code, message } });
}

// ---------- Token 管理（Studio 会话鉴权） ----------
router.post('/tokens', requireStudioUser, async (req, res) => {
  try {
    const created = await apiAuth.createToken(req.studioUser.userId, req.body?.name);
    res.json(created);
  } catch (err) {
    handle(res, err, 'TOKEN_CREATE_FAILED');
  }
});

router.get('/tokens', requireStudioUser, async (req, res) => {
  try {
    res.json({ tokens: await apiAuth.listTokens(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'TOKEN_LIST_FAILED');
  }
});

router.delete('/tokens/:id', requireStudioUser, async (req, res) => {
  try {
    const ok = await apiAuth.revokeToken(req.studioUser.userId, Number(req.params.id));
    res.json({ success: ok });
  } catch (err) {
    handle(res, err, 'TOKEN_REVOKE_FAILED');
  }
});

// ---------- 以下全部要求外部 API Key ----------
router.use(apiAuth.requireStudioApiKey);

router.get('/manifest', (req, res) => {
  res.json({
    name: 'KBITAI Studio API',
    version: '1.0',
    base: '/api/studio-api',
    auth: { header: 'X-Studio-Api-Key', alternative: 'Authorization: Bearer <token>' },
    description: '外部 Skill / Agent 调用工作室：项目、任务单、媒体生成、画布图谱与交付物',
    endpoints: [
      'GET /capabilities',
      'GET /projects',
      'POST /projects',
      'GET /projects/:id',
      'GET /projects/:id/graph',
      'POST /projects/:id/media/generate',
      'POST /projects/:id/media/video',
      'POST /projects/:id/media/audio',
      'GET /briefs?projectId=',
      'POST /briefs',
      'GET /briefs/:id',
      'POST /briefs/:id/plan',
      'POST /briefs/:id/run-all',
      'POST /briefs/:id/items/:itemId/run',
      'POST /briefs/:id/items/:itemId/deliverables',
      'GET /jobs/:jobId'
    ]
  });
});

router.get('/capabilities', (req, res) => {
  res.json({
    taskTemplates: listTemplates().map((tpl) => ({
      key: tpl.key,
      name: tpl.name,
      tasks: (tpl.tasks || []).map((task) => ({ title: task.title, kind: task.kind }))
    })),
    mediaOperations: Object.entries(media.OPERATIONS).map(([key, value]) => ({ key, label: value.label })),
    videoShots: VIDEO_SHOTS,
    audioMoods: Object.keys(MOODS),
    budgetUnitPrices: unitPrices()
  });
});

router.get('/projects', async (req, res) => {
  try {
    res.json({ projects: await projects.list(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'PROJECT_LIST_FAILED');
  }
});

router.post('/projects', async (req, res) => {
  const rootPath = String(req.body?.rootPath || '').trim();
  if (rootPath) {
    try {
      assertAllowed(rootPath);
    } catch (err) {
      return handle(res, err, 'PROJECT_CREATE_FAILED');
    }
  }
  try {
    res.json(await projects.create(req.studioUser.userId, { ...req.body, rootPath }));
  } catch (err) {
    handle(res, err, 'PROJECT_CREATE_FAILED');
  }
});

router.get('/projects/:id', async (req, res) => {
  try {
    res.json({ project: await projects.get(req.studioUser.userId, Number(req.params.id)) });
  } catch (err) {
    handle(res, err, 'PROJECT_READ_FAILED');
  }
});

router.get('/projects/:id/graph', async (req, res) => {
  try {
    const userId = req.studioUser.userId;
    const projectId = Number(req.params.id);
    const project = await projects.get(userId, projectId);
    const list = await media.listProjectMedia(userId, projectId);
    const sketches = Array.isArray(project.sketches) ? project.sketches : [];
    const nodes = [
      ...sketches.map((sketch, index) => ({ id: `sketch-${index}`, type: 'sketch', url: sketch.url, title: sketch.name, prompt: sketch.visionText || sketch.note || '' })),
      ...list.map((item) => ({ id: `media-${item.id}`, type: item.operation === 'video' ? 'video' : item.operation === 'audio' ? 'audio' : 'image', url: item.url, title: `${item.operation} · #${item.id}`, prompt: item.prompt || '', operation: item.operation }))
    ];
    const edges = list.filter((item) => item.referenceUrl).map((item) => ({ from: item.referenceUrl, to: item.url, kind: 'reference' }));
    res.json({ nodes, edges });
  } catch (err) {
    handle(res, err, 'GRAPH_READ_FAILED');
  }
});

router.post('/projects/:id/media/generate', async (req, res) => {
  try {
    res.json(await media.generate(req.studioUser.userId, { ...(req.body || {}), projectId: Number(req.params.id) }));
  } catch (err) {
    handle(res, err, 'MEDIA_GENERATE_FAILED');
  }
});

router.post('/projects/:id/media/video', async (req, res) => {
  try {
    res.json(await generateVideo(req.studioUser.userId, { ...(req.body || {}), projectId: Number(req.params.id) }));
  } catch (err) {
    handle(res, err, 'MEDIA_VIDEO_FAILED');
  }
});


router.post('/projects/:id/media/audio', async (req, res) => {
  try {
    res.json(await generateAudio(req.studioUser.userId, { ...(req.body || {}), projectId: Number(req.params.id) }));
  } catch (err) {
    handle(res, err, 'MEDIA_AUDIO_FAILED');
  }
});

router.get('/briefs', async (req, res) => {
  try {
    res.json({ briefs: await briefs.listBriefs(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'BRIEF_LIST_FAILED');
  }
});

router.post('/briefs', async (req, res) => {
  try {
    res.json(await briefs.createBrief(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'BRIEF_CREATE_FAILED');
  }
});

router.get('/briefs/:id', async (req, res) => {
  try {
    res.json(await briefs.getBrief(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'BRIEF_READ_FAILED');
  }
});

router.post('/briefs/:id/plan', async (req, res) => {
  try {
    res.json(await briefs.planBrief(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'BRIEF_PLAN_FAILED');
  }
});

router.post('/briefs/:id/run-all', async (req, res) => {
  try {
    res.json(await briefs.runAll(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'BRIEF_RUN_ALL_FAILED');
  }
});

router.post('/briefs/:id/items/:itemId/run', async (req, res) => {
  try {
    res.json(await briefs.startItem(req.studioUser.userId, Number(req.params.itemId)));
  } catch (err) {
    handle(res, err, 'ITEM_RUN_FAILED');
  }
});

router.post('/briefs/:id/items/:itemId/deliverables', async (req, res) => {
  try {
    res.json(await deliverables.createFromItem(req.studioUser.userId, Number(req.params.itemId), String(req.body?.type || 'pptx')));
  } catch (err) {
    handle(res, err, 'DELIVERABLE_CREATE_FAILED');
  }
});

router.get('/jobs/:jobId', async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT job_id, type, model, status, progress, output_json, error_message, created_at, finished_at FROM kbit_jobs WHERE job_id = ? AND user_id = ? LIMIT 1',
      [req.params.jobId, req.studioUser.userId]
    );
    if (!rows[0]) throw Object.assign(new Error('任务不存在'), { code: 'JOB_NOT_FOUND' });
    const row = rows[0];
    let output = null;
    try { output = row.output_json ? JSON.parse(row.output_json) : null; } catch { output = null; }
    res.json({ job: { id: row.job_id, type: row.type, model: row.model, status: row.status, progress: row.progress, output, error: row.error_message, createdAt: row.created_at, finishedAt: row.finished_at } });
  } catch (err) {
    handle(res, err, 'JOB_READ_FAILED');
  }
});

module.exports = router;
