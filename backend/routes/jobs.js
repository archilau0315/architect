/**
 * 统一任务接口（创建 / 查询 / SSE 进度）
 * 挂载：/api/jobs
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireStudioUser } = require('../services/studioAuth');
const jobRunner = require('../services/jobRunner');
const providerRegistry = require('../services/providerRegistry');
const flags = require('../services/featureFlags');
const rbac = require('../services/rbacService');
const variantService = require('../services/variantService');
const agentService = require('../services/agentService');

function jobProjectId(row) {
  try {
    const input = typeof row.input_json === 'string' ? JSON.parse(row.input_json || '{}') : (row.input_json || {});
    return input.projectId ? Number(input.projectId) : null;
  } catch { return null; }
}

async function canReadJob(userId, row) {
  if (String(row.user_id) === String(userId)) return true;
  if (!flags.isEnabled('RBAC')) return false;
  const projectId = jobProjectId(row);
  if (!projectId) return false;
  return Boolean(await rbac.getRole(userId, projectId));
}

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function toClientJob(row) {
  if (!row) return null;
  const parse = (value, fallback) => {
    if (!value) return fallback;
    try {
      return typeof value === 'string' ? JSON.parse(value) : value;
    } catch {
      return fallback;
    }
  };
  return {
    jobId: row.job_id,
    type: row.type,
    providerKey: row.provider_key,
    model: row.model,
    status: row.status,
    progress: row.progress,
    output: parse(row.output_json, null),
    usage: parse(row.cost_json, null)?.usage || null,
    error: row.error_code ? { code: row.error_code, message: row.error_message } : null,
    variantGroupId: row.variant_group_id || null,
    parentJobId: row.parent_job_id || null,
    createdAt: row.created_at,
    finishedAt: row.finished_at
  };
}

// 最近任务
router.get('/', requireStudioUser, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const useRbac = flags.isEnabled('RBAC');
    const [rows] = useRbac
      ? await db.query(
          "SELECT * FROM kbit_jobs WHERE user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.user_id = ? AND m.project_id = COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(input_json, '$.projectId')) AS UNSIGNED), 0)) ORDER BY created_at DESC LIMIT ?",
          [req.studioUser.userId, req.studioUser.userId, limit]
        )
      : await db.query('SELECT * FROM kbit_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', [req.studioUser.userId, limit]);
    res.json({ jobs: rows.map((row) => ({ ...toClientJob(row), output: null })) });
  } catch (err) {
    console.error('[Jobs] 列表查询失败:', err.message);
    res.status(500).json({ error: { code: 'JOB_LIST_FAILED', message: '任务列表加载失败' } });
  }
});

// 创建任务
router.post('/', requireStudioUser, async (req, res) => {
  const type = String(req.body?.type || 'chat');
  const input = req.body?.input && typeof req.body.input === 'object' ? { ...req.body.input } : {};

  // E8：指派了员工就用他的默认厂商与模型，用户显式传参优先
  let agent = null;
  if (input.agentId) {
    try {
      agent = await agentService.resolveAgent(req.studioUser.userId, input.agentId);
    } catch (err) {
      console.error('[Jobs] 员工解析失败:', err.message);
    }
    if (!agent) return fail(res, 404, 'AGENT_NOT_FOUND', '员工不存在、已停用或无权使用');
  }

  const providerKey = String(req.body?.providerKey || '').trim() || (agent && agent.providerKey) || '';
  const model = String(req.body?.model || '').trim() || (agent && agent.model) || '';
  if (input.projectId && flags.isEnabled('RBAC')) {
    const role = await rbac.getRole(req.studioUser.userId, Number(input.projectId));
    if (!['owner', 'editor'].includes(role)) return fail(res, 403, 'RBAC_FORBIDDEN', '只有项目 owner/editor 可以创建项目任务');
  }

  if (!jobRunner.SUPPORTED_TYPES.includes(type)) {
    return fail(res, 501, 'UNSUPPORTED_TYPE', '该任务类型暂未开放');
  }

  const isLocal = type === 'ppt' || type === 'html' || type === 'video_merge' || type === 'knowledge_import';
  if (!isLocal && !providerKey) return fail(res, 400, 'PROVIDER_REQUIRED', '请选择厂商');
  if (!isLocal && !model) return fail(res, 400, 'MODEL_REQUIRED', '请选择模型');
  if (type === 'chat' && !Array.isArray(input.messages)) {
    return fail(res, 400, 'MESSAGES_REQUIRED', 'messages 不能为空');
  }
  if ((type === 'image' || type === 'video') && !String(input.prompt || '').trim()) {
    return fail(res, 400, 'PROMPT_REQUIRED', '提示词不能为空');
  }
  if (type === 'redraw') {
    if (!String(input.prompt || '').trim()) return fail(res, 400, 'PROMPT_REQUIRED', '请写清楚这一块要怎么改');
    if (!String(input.baseImageUrl || input.imageUrl || '').trim()) {
      return fail(res, 400, 'IMAGE_REQUIRED', '缺少原图地址');
    }
    const region = input.region || {};
    const ok = ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(Number(region[k])));
    if (!ok || Number(region.w) < 0.02 || Number(region.h) < 0.02) {
      return fail(res, 400, 'REGION_REQUIRED', '请先在图上框出要改的区域');
    }
  }
  if (type === 'knowledge_import' && !String(input.path || '').trim()) {
    return fail(res, 400, 'PATH_REQUIRED', '请填写要导入的目录');
  }
  if (type === 'ppt' && !Array.isArray(input.slides) && !(input.deck && typeof input.deck === 'object')) {
    return fail(res, 400, 'SLIDES_REQUIRED', '幻灯片大纲或方案册数据不能为空');
  }
  if (type === 'html' && !String(input.content || input.html || '').trim()) {
    return fail(res, 400, 'CONTENT_REQUIRED', 'HTML 内容不能为空');
  }
  if (type === 'video_merge' && (!Array.isArray(input.clips) || input.clips.length === 0)) {
    return fail(res, 400, 'CLIPS_REQUIRED', '请至少接入一段视频');
  }

  // 安全：前端不允许携带明文密钥
  delete input.apiKey;
  delete input.key;

  try {
    // 变体分叉：父任务必须是自己能看的，避免挂到别人的方案下
    if (input.parentJobId) {
      const parent = await jobRunner.getJob(String(input.parentJobId));
      if (!parent || !(await canReadJob(req.studioUser.userId, parent))) {
        return fail(res, 404, 'PARENT_JOB_NOT_FOUND', '父方案不存在或无权访问');
      }
    }

    let keyId = null;
    if (!isLocal) {
      const provider = await providerRegistry.getProvider(providerKey, req.studioUser.userId);
      if (!provider) return fail(res, 400, 'PROVIDER_NOT_FOUND', '厂商不存在');
      if (!provider.platform) {
        const envKey = providerKey === 'openrouter' ? process.env.OPENROUTER_API_KEY : '';
        if (!envKey) {
          const [keyRows] = await db.query(
            'SELECT id FROM kbit_user_api_keys WHERE user_id = ? AND provider_key = ? LIMIT 1',
            [req.studioUser.userId, providerKey]
          );
          if (keyRows.length === 0) {
            return fail(res, 400, 'KEY_NOT_CONFIGURED', '请先在模型市场为该厂商配置密钥');
          }
          keyId = keyRows[0].id;
        }
      }
    }

    const jobId = await jobRunner.createJob({
      userId: req.studioUser.userId,
      type,
      providerKey: providerKey || 'local',
      model: model || 'local',
      priority: req.body?.priority ?? 0,
      input: keyId ? { ...input, keyId } : input
    });
    res.json({ jobId, status: 'queued' });
  } catch (err) {
    if (err.code === 'CONSENT_REQUIRED') {
      return res.status(428).json({ error: { code: 'CONSENT_REQUIRED', message: err.message || '需要先确认数据外发', details: err.details || undefined } });
    }
    if (err.code === 'EGRESS_BLOCKED') {
      return res.status(403).json({ error: { code: 'EGRESS_BLOCKED', message: err.message || '出口策略拒绝', details: err.details || undefined } });
    }
    if (String(err.code || '').startsWith('EMPLOYEE_')) {
      return res.status(403).json({ error: { code: err.code, message: err.message || '员工权限不足', details: err.details || undefined } });
    }
    console.error('[Jobs] 创建失败:', err.message);
    res.status(500).json({ error: { code: 'JOB_CREATE_FAILED', message: '任务创建失败，请确认数据库已迁移' } });
  }
});

// 取消任务
router.post('/:jobId/cancel', requireStudioUser, async (req, res) => {
  try {
    const result = await jobRunner.cancelJob(req.params.jobId, req.studioUser.userId);
    if (result.ok) return res.json({ success: true, status: 'cancelled' });
    const map = {
      NOT_FOUND: [404, 'JOB_NOT_FOUND', '任务不存在'],
      FORBIDDEN: [403, 'JOB_FORBIDDEN', '无权操作该任务'],
      NOT_CANCELLABLE: [409, 'JOB_NOT_CANCELLABLE', '任务已结束，无法取消']
    };
    const [status, code, message] = map[result.reason] || [400, 'CANCEL_FAILED', '取消失败'];
    fail(res, status, code, message);
  } catch (err) {
    console.error('[Jobs] 取消失败:', err.message);
    res.status(500).json({ error: { code: 'CANCEL_FAILED', message: '取消失败' } });
  }
});

// 重试任务
router.post('/:jobId/retry', requireStudioUser, async (req, res) => {
  try {
    const result = await jobRunner.retryJob(req.params.jobId, req.studioUser.userId);
    if (result.ok) return res.json({ success: true, status: 'queued' });
    const map = {
      NOT_FOUND: [404, 'JOB_NOT_FOUND', '任务不存在'],
      FORBIDDEN: [403, 'JOB_FORBIDDEN', '无权操作该任务'],
      NOT_RETRYABLE: [409, 'JOB_NOT_RETRYABLE', '只有失败或已取消的任务可以重试'],
      MAX_ATTEMPTS: [429, 'JOB_MAX_ATTEMPTS', '重试次数已用尽']
    };
    const [status, code, message] = map[result.reason] || [400, 'RETRY_FAILED', '重试失败'];
    fail(res, status, code, message);
  } catch (err) {
    console.error('[Jobs] 重试失败:', err.message);
    res.status(500).json({ error: { code: 'RETRY_FAILED', message: '重试失败' } });
  }
});

function jobInput(row) {
  try {
    return typeof row.input_json === 'string' ? JSON.parse(row.input_json || '{}') : (row.input_json || {});
  } catch {
    return {};
  }
}

/** 对比图注：用户标签 → 提示词首句 → 顺序编号 */
function variantCaption(row, index) {
  const input = jobInput(row);
  const label = String(input.label || input.title || '').replace(/\s+/g, ' ').trim();
  if (label) return label.slice(0, 60);
  const prompt = String(input.prompt || '').replace(/\s+/g, ' ').trim();
  if (prompt) return prompt.slice(0, 40);
  return `方案 ${index + 1}`;
}

// 变体组：可指定基准版本与 2-4 张参与对比（E4：任意两张一键对比）
router.get('/variants/:groupId', requireStudioUser, async (req, res) => {
  const groupId = String(req.params.groupId || '').trim();
  if (!groupId) return fail(res, 400, 'VARIANT_GROUP_REQUIRED', '缺少变体组 ID');
  // ids 用于对比卡：一次最多 4 张；baseline 可指定组内任意一版当基准
  const wantedIds = String(req.query.ids || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 4);
  const baselineId = String(req.query.baseline || '').trim();
  try {
    const [rows] = await db.query(
      'SELECT * FROM kbit_jobs WHERE variant_group_id = ? ORDER BY created_at ASC LIMIT 20',
      [groupId]
    );
    // 沿用任务读权限：组里没有自己看得到的版本就当作不存在
    const readable = [];
    for (const row of rows) {
      if (await canReadJob(req.studioUser.userId, row)) readable.push(row);
    }
    if (readable.length === 0) {
      return fail(res, 404, 'VARIANT_GROUP_NOT_FOUND', '变体组不存在或无权访问');
    }

    const scope = wantedIds.length > 0
      ? readable.filter((row) => wantedIds.includes(row.job_id))
      : readable;
    if (scope.length === 0) {
      return fail(res, 404, 'VARIANT_NOT_IN_GROUP', '所选版本不在该变体组内');
    }

    const baseline = readable.find((row) => row.job_id === baselineId)
      || scope.find((row) => !row.parent_job_id)
      || scope[0];
    const base = toClientJob(baseline);
    const baselineUrl = base.output?.images?.[0]?.url || null;

    const variants = [];
    for (const row of scope) {
      const job = toClientJob(row);
      const imageUrl = job.output?.images?.[0]?.url || null;
      let diff;
      if (row.job_id === baseline.job_id) {
        diff = { ok: true, pixelDiff: 0, structureScore: 100, baseline: true, note: variantService.NOTE };
      } else if (!baselineUrl || !imageUrl) {
        diff = { ok: false, reason: '该版本暂无可比对的图片', note: variantService.NOTE };
      } else if (variants.length > 8) {
        diff = { ok: false, reason: '同组版本较多，本次只比对前 8 张', note: variantService.NOTE };
      } else {
        diff = await variantService.compareVisual(baselineUrl, imageUrl);
      }
      variants.push({
        jobId: job.jobId,
        parentJobId: job.parentJobId,
        caption: variantCaption(row, variants.length),
        status: job.status,
        createdAt: job.createdAt,
        imageUrl,
        diff
      });
    }

    res.json({
      groupId,
      baselineJobId: baseline.job_id,
      baselineInScope: scope.some((row) => row.job_id === baseline.job_id),
      variants,
      note: variantService.NOTE
    });
  } catch (err) {
    if (err.code === 'ER_BAD_FIELD_ERROR') {
      return fail(res, 501, 'VARIANT_SCHEMA_MISSING', '数据库未升级：请先执行 database/variants.sql');
    }
    console.error('[Jobs] 变体组查询失败:', err.message);
    res.status(500).json({ error: { code: 'VARIANT_QUERY_FAILED', message: '变体组加载失败' } });
  }
});

// 任务详情
router.get('/:jobId', requireStudioUser, async (req, res) => {
  try {
    const row = await jobRunner.getJob(req.params.jobId);
    if (!row || !(await canReadJob(req.studioUser.userId, row))) {
      return fail(res, 404, 'JOB_NOT_FOUND', '任务不存在或无权访问');
    }
    res.json({ job: toClientJob(row) });
  } catch (err) {
    console.error('[Jobs] 详情查询失败:', err.message);
    res.status(500).json({ error: { code: 'JOB_QUERY_FAILED', message: '任务查询失败' } });
  }
});

// SSE 进度流
router.get('/:jobId/stream', requireStudioUser, async (req, res) => {
  const jobId = req.params.jobId;
  try {
    const row = await jobRunner.getJob(jobId);
    if (!row || !(await canReadJob(req.studioUser.userId, row))) {
      return fail(res, 404, 'JOB_NOT_FOUND', '任务不存在或无权访问');
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const job = toClientJob(row);

    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) {
      send(job.status === 'succeeded' ? 'done' : 'failed', { jobId, ...job });
      return res.end();
    }

    send('snapshot', { jobId, status: job.status, progress: job.progress });

    const unsubscribe = jobRunner.subscribe(jobId, res);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);
    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  } catch (err) {
    console.error('[Jobs] SSE 建立失败:', err.message);
    res.status(500).json({ error: { code: 'STREAM_FAILED', message: '进度通道建立失败' } });
  }
});

module.exports = router;
