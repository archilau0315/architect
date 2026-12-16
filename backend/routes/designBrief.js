/**
 * B-02 设计 Brief + G1 确认
 * 挂载 /api：
 *   GET  /projects/:id/design-brief
 *   POST /projects/:id/design-brief/draft
 *   PATCH /design-briefs/:id
 *   POST /design-briefs/:id/confirm
 *   POST /design-briefs/:id/revise
 *   GET  /design-briefs/:id/versions
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const designBrief = require('../services/designBriefService');

function handle(res, err) {
  const map = {
    VALIDATION_FAILED: 400,
    PROJECT_NOT_FOUND: 404,
    NOT_FOUND: 404,
    VERSION_CONFLICT: 409,
    GATE_PENDING: 409
  };
  const status = map[err.code] || 500;
  res.status(status).json({
    error: { code: err.code || 'DESIGN_BRIEF_ERROR', message: err.message || '请求失败', details: err.details || undefined }
  });
}

router.get('/projects/:id/design-brief', requireStudioUser, async (req, res) => {
  try {
    res.json(await designBrief.getBriefState(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err);
  }
});

router.post('/projects/:id/design-brief/draft', requireStudioUser, async (req, res) => {
  try {
    const state = await designBrief.createDraft(req.studioUser.userId, Number(req.params.id), {
      forceNew: Boolean(req.body && req.body.forceNew)
    });
    res.json(state);
  } catch (err) {
    handle(res, err);
  }
});

router.patch('/design-briefs/:id', requireStudioUser, async (req, res) => {
  try {
    const state = await designBrief.updateBrief(req.studioUser.userId, Number(req.params.id), req.body || {});
    res.json(state);
  } catch (err) {
    handle(res, err);
  }
});

router.post('/design-briefs/:id/confirm', requireStudioUser, async (req, res) => {
  try {
    const state = await designBrief.confirmBrief(req.studioUser.userId, Number(req.params.id), req.body || {});
    res.json(state);
  } catch (err) {
    handle(res, err);
  }
});

router.post('/design-briefs/:id/revise', requireStudioUser, async (req, res) => {
  try {
    const state = await designBrief.reviseBrief(req.studioUser.userId, Number(req.params.id));
    res.json(state);
  } catch (err) {
    handle(res, err);
  }
});

router.get('/design-briefs/:id/versions', requireStudioUser, async (req, res) => {
  try {
    res.json({ versions: await designBrief.listVersions(req.studioUser.userId, Number(req.params.id)) });
  } catch (err) {
    handle(res, err);
  }
});

module.exports = router;
