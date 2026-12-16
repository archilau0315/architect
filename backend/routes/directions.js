/**
 * B-03 方向 + G2
 * 挂载 /api：
 *   GET  /projects/:id/directions
 *   POST /projects/:id/directions/generate
 *   POST /directions/:id/select
 *   POST /directions/:id/reject
 *   POST /directions/:id/archive
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const directionService = require('../services/directionService');

function handle(res, err) {
  const map = { VALIDATION_FAILED: 400, PROJECT_NOT_FOUND: 404, NOT_FOUND: 404, VERSION_CONFLICT: 409, GATE_PENDING: 409 };
  res.status(map[err.code] || 500).json({
    error: { code: err.code || 'DIRECTION_ERROR', message: err.message || '请求失败', details: err.details || undefined }
  });
}

router.get('/projects/:id/directions', requireStudioUser, async (req, res) => {
  try {
    res.json(await directionService.listState(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err);
  }
});

router.post('/projects/:id/directions/generate', requireStudioUser, async (req, res) => {
  try {
    const state = await directionService.generateDirections(req.studioUser.userId, Number(req.params.id), {
      force: Boolean(req.body && req.body.force)
    });
    res.json(state);
  } catch (err) {
    handle(res, err);
  }
});

router.post('/directions/:id/select', requireStudioUser, async (req, res) => {
  try {
    res.json(await directionService.selectDirection(req.studioUser.userId, Number(req.params.id), req.body || {}));
  } catch (err) {
    handle(res, err);
  }
});

router.post('/directions/:id/reject', requireStudioUser, async (req, res) => {
  try {
    res.json(await directionService.rejectDirection(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err);
  }
});

router.post('/directions/:id/archive', requireStudioUser, async (req, res) => {
  try {
    res.json(await directionService.archiveDirection(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err);
  }
});

module.exports = router;
