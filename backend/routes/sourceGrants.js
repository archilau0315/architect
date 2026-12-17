/**
 * C-01 只读目录授权接口
 * 挂载 /api：
 *   GET  /projects/:id/source-grants
 *   POST /projects/:id/source-grants
 *   POST /source-grants/:id/revoke
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const grants = require('../services/sourceGrantService');

function handle(res, err) {
  const map = { PROJECT_NOT_FOUND: 404, NOT_FOUND: 404, VALIDATION_FAILED: 400, PATH_NOT_ALLOWED: 400, PATH_NOT_FOUND: 400, SOURCE_GRANT_REQUIRED: 403 };
  res.status(map[err.code] || 500).json({
    error: { code: err.code || 'SOURCE_GRANT_ERROR', message: err.message || '请求失败', details: err.details || undefined }
  });
}

router.get('/projects/:id/source-grants', requireStudioUser, async (req, res) => {
  try { res.json({ grants: await grants.listGrants(req.studioUser.userId, Number(req.params.id)) }); } catch (err) { handle(res, err); }
});

router.post('/projects/:id/source-grants', requireStudioUser, async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await grants.createGrant(req.studioUser.userId, Number(req.params.id), {
      rootPath: body.rootPath || null,
      excludes: Array.isArray(body.excludes) ? body.excludes : []
    }));
  } catch (err) { handle(res, err); }
});

router.post('/source-grants/:id/revoke', requireStudioUser, async (req, res) => {
  try { res.json(await grants.revokeGrant(req.studioUser.userId, Number(req.params.id))); } catch (err) { handle(res, err); }
});

module.exports = router;
