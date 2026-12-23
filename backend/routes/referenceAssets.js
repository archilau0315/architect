/**
 * 参考资产接口（E1）
 * 挂载：/api/reference-assets
 * 说明：列表/保存/删除 + 解析（这次出图实际会用到的参考图与角色）
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const referenceAssets = require('../services/referenceAssetService');

function fail(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

function handle(res, err, fallbackCode, fallbackMessage) {
  const code = err && err.code;
  if (code === 'URL_REQUIRED') return fail(res, 400, code, err.message);
  if (code === 'ASSET_LIMIT_REACHED') return fail(res, 409, code, err.message);
  if (code === 'ASSET_NOT_FOUND') return fail(res, 404, code, err.message);
  if (code === 'ASSET_TABLE_MISSING') return fail(res, 503, code, err.message);
  console.error(`[ReferenceAssets] ${fallbackMessage}:`, err);
  return fail(res, 500, fallbackCode, fallbackMessage);
}

function idsOf(value) {
  return String(value || '')
    .split(',')
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0);
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    const projectId = req.query.projectId ? Number(req.query.projectId) : null;
    const assets = await referenceAssets.listAssets(req.studioUser.userId, { projectId });
    res.json({ assets, roles: referenceAssets.ROLES, roleLabels: referenceAssets.ROLE_LABEL, limit: referenceAssets.MAX_PER_PROJECT });
  } catch (err) {
    handle(res, err, 'ASSET_LIST_FAILED', '参考资产加载失败');
  }
});

router.get('/resolve', requireStudioUser, async (req, res) => {
  try {
    const assets = await referenceAssets.resolveForJob(req.studioUser.userId, {
      projectId: req.query.projectId ? Number(req.query.projectId) : null,
      assetIds: idsOf(req.query.assetIds)
    });
    res.json({ assets, references: referenceAssets.toReferences(assets) });
  } catch (err) {
    handle(res, err, 'ASSET_RESOLVE_FAILED', '参考资产解析失败');
  }
});

router.post('/', requireStudioUser, async (req, res) => {
  try {
    const result = await referenceAssets.saveAsset(req.studioUser.userId, req.body || {});
    res.json(result);
  } catch (err) {
    handle(res, err, 'ASSET_SAVE_FAILED', '参考资产保存失败');
  }
});

router.patch('/:id', requireStudioUser, async (req, res) => {
  try {
    const result = await referenceAssets.saveAsset(req.studioUser.userId, { ...(req.body || {}), id: Number(req.params.id) });
    res.json(result);
  } catch (err) {
    handle(res, err, 'ASSET_SAVE_FAILED', '参考资产保存失败');
  }
});

router.delete('/:id', requireStudioUser, async (req, res) => {
  try {
    await referenceAssets.deleteAsset(req.studioUser.userId, Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'ASSET_DELETE_FAILED', '参考资产删除失败');
  }
});

module.exports = router;
