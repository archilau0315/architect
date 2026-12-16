/**
 * 数据外发同意与模型调用记录（阶段 B-06 骨架）
 * 挂载于 /api：/api/consents/*、/api/projects/:id/consents、/api/projects/:id/model-calls
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const egress = require('../services/egressGateway');

function handle(res, err, fallbackStatus = 500) {
  const map = {
    VALIDATION_FAILED: 400,
    CONSENT_REQUIRED: 428,
    FORBIDDEN: 403,
    NOT_FOUND: 404
  };
  const status = map[err.code] || fallbackStatus;
  res.status(status).json({ error: { code: err.code || 'EGRESS_ERROR', message: err.message || '请求失败', details: err.details || undefined } });
}

router.post('/consents/preview', requireStudioUser, async (req, res) => {
  try {
    const preview = await egress.previewConsent(req.studioUser.userId, req.body || {});
    res.json(preview);
  } catch (err) {
    handle(res, err);
  }
});

router.post('/consents', requireStudioUser, async (req, res) => {
  try {
    const consent = await egress.createConsent(req.studioUser.userId, req.body || {});
    res.json(consent);
  } catch (err) {
    handle(res, err);
  }
});

router.get('/projects/:id/consents', requireStudioUser, async (req, res) => {
  try {
    res.json({ consents: await egress.listConsents(req.studioUser.userId, Number(req.params.id)) });
  } catch (err) {
    handle(res, err);
  }
});

router.delete('/consents/:id', requireStudioUser, async (req, res) => {
  try {
    const revoked = await egress.revokeConsent(req.studioUser.userId, Number(req.params.id));
    if (!revoked) return handle(res, Object.assign(new Error('同意记录不存在或已撤销'), { code: 'NOT_FOUND' }));
    res.json({ revoked: true });
  } catch (err) {
    handle(res, err);
  }
});

router.get('/projects/:id/model-calls', requireStudioUser, async (req, res) => {
  try {
    res.json({ calls: await egress.listModelCalls(req.studioUser.userId, Number(req.params.id)) });
  } catch (err) {
    handle(res, err);
  }
});

module.exports = router;
