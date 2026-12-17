/**
 * E-02 素材来源与版本接口，挂载 /api/artifacts
 *   GET  /?projectId=
 *   GET  /:id
 *   POST /
 *   POST /:id/versions
 *   POST /versions/:id/adopt
 *   POST /versions/:id/links
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const artifacts = require('../services/artifactService');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = {
    ARTIFACT_NOT_FOUND: [404, '产物不存在或无权访问'], ARTIFACT_VERSION_NOT_FOUND: [404, '产物版本不存在或无权访问'],
    VALIDATION_FAILED: [400, '参数不合法']
  };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[Artifacts] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.get('/', requireStudioUser, async (req, res) => {
  try { res.json({ artifacts: await artifacts.listArtifacts(req.studioUser.userId, req.query.projectId ? Number(req.query.projectId) : null) }); }
  catch (err) { handle(res, err, 'ARTIFACT_LIST_FAILED', '产物列表加载失败'); }
});

router.post('/', requireStudioUser, async (req, res) => {
  try { res.json(await artifacts.createArtifact(req.studioUser.userId, req.body || {})); }
  catch (err) { handle(res, err, 'ARTIFACT_CREATE_FAILED', '产物创建失败'); }
});

router.get('/:id', requireStudioUser, async (req, res) => {
  try { res.json(await artifacts.getArtifact(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'ARTIFACT_READ_FAILED', '产物读取失败'); }
});

router.post('/:id/versions', requireStudioUser, async (req, res) => {
  try { res.json(await artifacts.addVersion(req.studioUser.userId, Number(req.params.id), req.body || {})); }
  catch (err) { handle(res, err, 'ARTIFACT_VERSION_ADD_FAILED', '产物版本添加失败'); }
});

router.post('/versions/:id/adopt', requireStudioUser, async (req, res) => {
  try { res.json(await artifacts.adoptVersion(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'ARTIFACT_ADOPT_FAILED', '产物版本切换失败'); }
});

router.post('/versions/:id/links', requireStudioUser, async (req, res) => {
  try { res.json(await artifacts.addLink(req.studioUser.userId, Number(req.params.id), req.body || {})); }
  catch (err) { handle(res, err, 'ARTIFACT_LINK_FAILED', '来源引用添加失败'); }
});

module.exports = router;
