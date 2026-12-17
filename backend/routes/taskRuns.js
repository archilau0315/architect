/**
 * B-04 TaskRun 与依赖（Task 以 kbit_brief_items 过渡承载）
 * 挂载 /api：
 *   GET/POST /tasks/:id/runs, GET /task-runs/:id, POST /task-runs/:id/cancel|retry
 *   GET/POST /tasks/:id/dependencies, DELETE /tasks/:id/dependencies/:dependsOnTaskId
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const runs = require('../services/taskRunService');
const feedback = require('../services/feedbackService');

function handle(res, err) {
  if (err.code === 'CONSENT_REQUIRED') {
    return res.status(428).json({ error: { code: 'CONSENT_REQUIRED', message: err.message || '需要先确认数据外发', details: err.details || undefined } });
  }
  if (err.code === 'EGRESS_BLOCKED') {
    return res.status(403).json({ error: { code: 'EGRESS_BLOCKED', message: err.message || '出口策略拒绝', details: err.details || undefined } });
  }
  const map = { VALIDATION_FAILED: 400, NOT_FOUND: 404, VERSION_CONFLICT: 409, GATE_PENDING: 409, NO_MODEL: 400, DIRECTION_NOT_FOUND: 404, TASK_RUN_NOT_FOUND: 404 };
  res.status(map[err.code] || 500).json({
    error: { code: err.code || 'TASK_RUN_ERROR', message: err.message || '请求失败', details: err.details || undefined }
  });
}

router.get('/tasks/:id/runs', requireStudioUser, async (req, res) => {
  try { res.json({ runs: await runs.listRuns(req.studioUser.userId, Number(req.params.id)) }); } catch (err) { handle(res, err); }
});

router.post('/tasks/:id/runs', requireStudioUser, async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await runs.startTaskRun(req.studioUser.userId, Number(req.params.id), {
      providerKey: body.providerKey || null,
      model: body.model || null,
      idempotencyKey: body.idempotencyKey || null,
      directionId: body.directionId || null
    }));
  } catch (err) { handle(res, err); }
});

router.get('/task-runs/:id', requireStudioUser, async (req, res) => {
  try { res.json({ run: await runs.getRun(req.studioUser.userId, Number(req.params.id)) }); } catch (err) { handle(res, err); }
});

router.get('/tasks/:id/feedback', requireStudioUser, async (req, res) => {
  try { res.json({ feedback: await feedback.listFeedback(req.studioUser.userId, Number(req.params.id)) }); } catch (err) { handle(res, err); }
});

router.post('/task-runs/:id/feedback', requireStudioUser, async (req, res) => {
  try {
    res.json(await feedback.addFeedback(req.studioUser.userId, Number(req.params.id), {
      verdict: req.body?.verdict || 'note',
      comment: req.body?.comment || ''
    }));
  } catch (err) { handle(res, err); }
});

router.post('/task-runs/:id/cancel', requireStudioUser, async (req, res) => {
  try { res.json({ run: await runs.cancelTaskRun(req.studioUser.userId, Number(req.params.id)) }); } catch (err) { handle(res, err); }
});

router.post('/task-runs/:id/retry', requireStudioUser, async (req, res) => {
  try {
    res.json(await runs.retryTaskRun(req.studioUser.userId, Number(req.params.id), { idempotencyKey: req.body?.idempotencyKey || null }));
  } catch (err) { handle(res, err); }
});

router.get('/tasks/:id/dependencies', requireStudioUser, async (req, res) => {
  try { res.json({ dependencies: await runs.listDependencies(req.studioUser.userId, Number(req.params.id)) }); } catch (err) { handle(res, err); }
});

router.post('/tasks/:id/dependencies', requireStudioUser, async (req, res) => {
  try {
    res.json({ dependencies: await runs.addDependency(req.studioUser.userId, Number(req.params.id), Number(req.body?.dependsOnTaskId)) });
  } catch (err) { handle(res, err); }
});

router.delete('/tasks/:id/dependencies/:dependsOnTaskId', requireStudioUser, async (req, res) => {
  try {
    res.json({ dependencies: await runs.removeDependency(req.studioUser.userId, Number(req.params.id), Number(req.params.dependsOnTaskId)) });
  } catch (err) { handle(res, err); }
});

module.exports = router;
