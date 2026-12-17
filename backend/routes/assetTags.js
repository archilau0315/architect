/**
 * E-01 风格标签接口，挂载 /api/asset-tags
 *   GET    /assets?projectId=
 *   GET    /assets/:assetType/:assetId
 *   GET    /search?tagGroup=&tag=&projectId=
 *   POST   /            { assetType, assetId, tagGroup, tag, license?, note? }
 *   DELETE /:id
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const tags = require('../services/assetTagService');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = {
    ASSET_NOT_FOUND: [404, '素材不存在或无权访问'], TAG_NOT_FOUND: [404, '标签不存在或无权访问'],
    VALIDATION_FAILED: [400, '参数不合法']
  };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[AssetTags] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.get('/assets', requireStudioUser, async (req, res) => {
  try { res.json({ assets: await tags.listTaggingAssets(req.studioUser.userId, req.query.projectId ? Number(req.query.projectId) : null) }); }
  catch (err) { handle(res, err, 'ASSET_TAG_ASSETS_FAILED', '素材列表加载失败'); }
});

router.get('/assets/:assetType/:assetId', requireStudioUser, async (req, res) => {
  try { res.json({ tags: await tags.listTags(req.studioUser.userId, req.params.assetType, Number(req.params.assetId)) }); }
  catch (err) { handle(res, err, 'ASSET_TAG_LIST_FAILED', '标签加载失败'); }
});

router.get('/search', requireStudioUser, async (req, res) => {
  try {
    res.json({ results: await tags.searchByTags(req.studioUser.userId, {
      tagGroup: req.query.tagGroup || null, tag: req.query.tag || null, projectId: req.query.projectId ? Number(req.query.projectId) : null
    }) });
  } catch (err) { handle(res, err, 'ASSET_TAG_SEARCH_FAILED', '标签检索失败'); }
});

router.post('/', requireStudioUser, async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await tags.addTag(req.studioUser.userId, {
      assetType: body.assetType, assetId: body.assetId, tagGroup: body.tagGroup, tag: body.tag, license: body.license, note: body.note
    }));
  } catch (err) { handle(res, err, 'ASSET_TAG_ADD_FAILED', '添加标签失败'); }
});

router.delete('/:id', requireStudioUser, async (req, res) => {
  try { res.json(await tags.removeTag(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'ASSET_TAG_REMOVE_FAILED', '删除标签失败'); }
});

module.exports = router;
