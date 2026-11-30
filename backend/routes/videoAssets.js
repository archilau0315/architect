const express = require('express');
const router = express.Router();
const assetService = require('../services/videoAssetService');
const { requireUser } = require('./videoTasks');
const { logger } = require('../services/loggerService');

/**
 * 可复用资产接口（P1-B）
 * 资产只存存储引用；删除为软删除，历史分镜/任务仍可追踪。
 * 挂载路径：/api/ph8/video-assets（必须先于通用 /api/ph8 路由加载）
 */

const fail = (res, error) => {
  const map = {
    NAME_REQUIRED: [400, 'NAME_REQUIRED', '资产名称不能为空'],
    INVALID_STORAGE_REF: [400, 'INVALID_STORAGE_REF', '资产存储引用不合法（不支持 Base64）'],
    PROJECT_NOT_FOUND: [404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问'],
    SCENE_NOT_FOUND: [404, 'SCENE_NOT_FOUND', '分镜不存在或无权访问'],
    ASSET_NOT_FOUND: [404, 'ASSET_NOT_FOUND', '资产不存在或无权访问']
  };
  const [status, code, message] = map[error] || [400, 'INVALID_REQUEST', '请求参数不合法'];
  return res.status(status).json({ error: { code, message } });
};

// 资产列表（可按项目/类型过滤）
router.get('/', requireUser, async (req, res) => {
  try {
    const assets = await assetService.listAssets(req.taskUser.userId, {
      projectId: req.query.projectId,
      assetType: req.query.assetType,
      limit: req.query.limit,
      offset: req.query.offset
    });
    res.json({ assets });
  } catch (err) {
    logger.error('[VideoAssets] 列表查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'ASSET_LIST_FAILED', message: '资产列表查询失败' } });
  }
});

// 登记资产
router.post('/', requireUser, async (req, res) => {
  try {
    const result = await assetService.createAsset({
      userId: req.taskUser.userId,
      projectId: req.body?.projectId,
      assetType: req.body?.assetType,
      name: req.body?.name,
      storageRef: req.body?.storageRef,
      mimeType: req.body?.mimeType,
      sizeBytes: req.body?.sizeBytes,
      meta: req.body?.meta,
      source: req.body?.source
    });
    if (result.error) return fail(res, result.error);
    res.status(201).json({ asset: result.asset });
  } catch (err) {
    logger.error('[VideoAssets] 创建失败', { error: err.message });
    res.status(500).json({ error: { code: 'ASSET_CREATE_FAILED', message: '资产登记失败' } });
  }
});

// 分镜引用的资产（含已软删除，便于追踪）；放在 /:assetId 之前避免误匹配
router.get('/scene/:sceneId', requireUser, async (req, res) => {
  try {
    const assets = await assetService.listSceneAssets(req.taskUser.userId, req.params.sceneId);
    res.json({ assets });
  } catch (err) {
    logger.error('[VideoAssets] 分镜资产查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_ASSET_LIST_FAILED', message: '分镜资产查询失败' } });
  }
});

// 分镜引用资产
router.post('/:assetId/link', requireUser, async (req, res) => {
  try {
    const result = await assetService.linkAsset({
      userId: req.taskUser.userId,
      sceneId: req.body?.sceneId,
      assetId: req.params.assetId,
      role: req.body?.role
    });
    if (result.error) return fail(res, result.error);
    res.json(result);
  } catch (err) {
    logger.error('[VideoAssets] 引用失败', { error: err.message });
    res.status(500).json({ error: { code: 'ASSET_LINK_FAILED', message: '资产引用失败' } });
  }
});

// 取消引用
router.delete('/:assetId/link/:sceneId', requireUser, async (req, res) => {
  try {
    const ok = await assetService.unlinkAsset({
      userId: req.taskUser.userId,
      sceneId: req.params.sceneId,
      assetId: req.params.assetId,
      role: req.query.role || null
    });
    res.json({ success: ok });
  } catch (err) {
    logger.error('[VideoAssets] 取消引用失败', { error: err.message });
    res.status(500).json({ error: { code: 'ASSET_UNLINK_FAILED', message: '取消引用失败' } });
  }
});

// 更新资产
router.patch('/:assetId', requireUser, async (req, res) => {
  try {
    const result = await assetService.updateAsset(req.params.assetId, req.taskUser.userId, req.body || {});
    if (!result) return fail(res, 'ASSET_NOT_FOUND');
    if (result.error) return fail(res, result.error);
    res.json({ asset: result.asset });
  } catch (err) {
    logger.error('[VideoAssets] 更新失败', { error: err.message });
    res.status(500).json({ error: { code: 'ASSET_UPDATE_FAILED', message: '资产更新失败' } });
  }
});

// 软删除资产
router.delete('/:assetId', requireUser, async (req, res) => {
  try {
    const ok = await assetService.softDeleteAsset(req.params.assetId, req.taskUser.userId);
    if (!ok) return fail(res, 'ASSET_NOT_FOUND');
    res.json({ success: true, deleted: true });
  } catch (err) {
    logger.error('[VideoAssets] 删除失败', { error: err.message });
    res.status(500).json({ error: { code: 'ASSET_DELETE_FAILED', message: '资产删除失败' } });
  }
});

module.exports = router;
