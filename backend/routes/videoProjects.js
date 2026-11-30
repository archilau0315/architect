const express = require('express');
const router = express.Router();
const projectService = require('../services/videoProjectService');
const sceneService = require('../services/videoSceneService');
const directorService = require('../services/videoDirectorService');
const { requireUser } = require('./videoTasks');
const { logger } = require('../services/loggerService');

/**
 * 项目与分镜接口（P1-B）
 * 身份只从 Session 解析；所有操作按 user_id 隔离。
 * 挂载路径：/api/ph8/video-projects（必须先于通用 /api/ph8 路由加载）
 */

const fail = (res, error) => {
  const map = {
    NAME_REQUIRED: [400, 'NAME_REQUIRED', '项目名称不能为空'],
    PROJECT_NOT_FOUND: [404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问'],
    SCENE_NOT_FOUND: [404, 'SCENE_NOT_FOUND', '分镜不存在或无权访问'],
    OUTLINE_REQUIRED: [400, 'OUTLINE_REQUIRED', '请提供创作大纲'],
    ORDER_REQUIRED: [400, 'ORDER_REQUIRED', '请提供分镜顺序'],
    INVALID_ORDER: [400, 'INVALID_ORDER', '分镜顺序参数不合法'],
    POSITIONS_REQUIRED: [400, 'POSITIONS_REQUIRED', '请提供分镜坐标']
  };
  const [status, code, message] = map[error] || [400, 'INVALID_REQUEST', '请求参数不合法'];
  return res.status(status).json({ error: { code, message } });
};

// 项目列表
router.get('/', requireUser, async (req, res) => {
  try {
    const projects = await projectService.listProjects(req.taskUser.userId, {
      limit: req.query.limit,
      offset: req.query.offset,
      status: typeof req.query.status === 'string' && req.query.status ? req.query.status : null
    });
    res.json({ projects });
  } catch (err) {
    logger.error('[VideoProjects] 列表查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'PROJECT_LIST_FAILED', message: '项目列表查询失败' } });
  }
});

// 新建项目
router.post('/', requireUser, async (req, res) => {
  try {
    const result = await projectService.createProject({
      userId: req.taskUser.userId,
      name: req.body?.name,
      outline: req.body?.outline,
      style: req.body?.style,
      spec: req.body?.spec
    });
    if (result.error) return fail(res, result.error);
    res.status(201).json({ project: result.project });
  } catch (err) {
    logger.error('[VideoProjects] 创建失败', { error: err.message });
    res.status(500).json({ error: { code: 'PROJECT_CREATE_FAILED', message: '项目创建失败' } });
  }
});

// 项目详情
router.get('/:projectId', requireUser, async (req, res) => {
  try {
    const project = await projectService.getProject(req.params.projectId, req.taskUser.userId);
    if (!project) return fail(res, 'PROJECT_NOT_FOUND');
    res.json({ project });
  } catch (err) {
    logger.error('[VideoProjects] 详情查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'PROJECT_DETAIL_FAILED', message: '项目详情查询失败' } });
  }
});

// AI 导演：生成分镜草案（只返回草案，不写库、不建任务、不扣视频费用）
router.post('/:projectId/plan-scenes', requireUser, async (req, res) => {
  try {
    const project = await projectService.getProject(req.params.projectId, req.taskUser.userId);
    if (!project) return fail(res, 'PROJECT_NOT_FOUND');
    const outline = String(req.body?.outline || project.outline || '').trim();
    if (!outline) return fail(res, 'OUTLINE_REQUIRED');
    const result = await directorService.planScenes({
      outline,
      style: req.body?.style !== undefined ? req.body.style : project.style,
      sceneCount: req.body?.sceneCount
    });
    if (result.error) return fail(res, result.error);
    res.json(result);
  } catch (err) {
    logger.error('[VideoDirector] 规划失败', { error: err.message });
    res.status(500).json({ error: { code: 'PLAN_FAILED', message: '分镜规划失败' } });
  }
});

// 更新项目
router.patch('/:projectId', requireUser, async (req, res) => {
  try {
    const result = await projectService.updateProject(req.params.projectId, req.taskUser.userId, req.body || {});
    if (!result) return fail(res, 'PROJECT_NOT_FOUND');
    if (result.error) return fail(res, result.error);
    res.json({ project: result.project });
  } catch (err) {
    logger.error('[VideoProjects] 更新失败', { error: err.message });
    res.status(500).json({ error: { code: 'PROJECT_UPDATE_FAILED', message: '项目更新失败' } });
  }
});

// 归档项目（软删除，保留分镜与任务追踪）
router.delete('/:projectId', requireUser, async (req, res) => {
  try {
    const ok = await projectService.archiveProject(req.params.projectId, req.taskUser.userId);
    if (!ok) return fail(res, 'PROJECT_NOT_FOUND');
    res.json({ success: true, archived: true });
  } catch (err) {
    logger.error('[VideoProjects] 归档失败', { error: err.message });
    res.status(500).json({ error: { code: 'PROJECT_ARCHIVE_FAILED', message: '项目归档失败' } });
  }
});

// 分镜列表
router.get('/:projectId/scenes', requireUser, async (req, res) => {
  try {
    const scenes = await sceneService.listScenes(req.taskUser.userId, req.params.projectId);
    res.json({ scenes });
  } catch (err) {
    logger.error('[VideoScenes] 列表查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_LIST_FAILED', message: '分镜列表查询失败' } });
  }
});

// 新建分镜
router.post('/:projectId/scenes', requireUser, async (req, res) => {
  try {
    const result = await sceneService.createScene({
      userId: req.taskUser.userId,
      projectId: req.params.projectId,
      title: req.body?.title,
      shotNote: req.body?.shotNote,
      prompt: req.body?.prompt,
      model: req.body?.model,
      params: req.body?.params,
      orderIndex: req.body?.orderIndex,
      estimatedCost: req.body?.estimatedCost
    });
    if (result.error) return fail(res, result.error);
    res.status(201).json({ scene: result.scene });
  } catch (err) {
    logger.error('[VideoScenes] 创建失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_CREATE_FAILED', message: '分镜创建失败' } });
  }
});

// 重排分镜（必须先于 /:sceneId 的精确匹配无冲突，POST 方法与创建不同路径）
router.post('/:projectId/scenes/reorder', requireUser, async (req, res) => {
  try {
    const result = await sceneService.reorderScenes(
      req.taskUser.userId,
      req.params.projectId,
      req.body?.orderedIds
    );
    if (result.error) return fail(res, result.error);
    res.json({ scenes: result.scenes });
  } catch (err) {
    logger.error('[VideoScenes] 重排失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_REORDER_FAILED', message: '分镜重排失败' } });
  }
});

// 批量保存画布坐标（P2；必须先于 /:sceneId 精确匹配，且不递增 version）
router.patch('/:projectId/scenes/positions', requireUser, async (req, res) => {
  try {
    const result = await sceneService.updateScenePositions(
      req.taskUser.userId,
      req.params.projectId,
      req.body?.positions
    );
    if (result.error) return fail(res, result.error);
    res.json({ scenes: result.scenes });
  } catch (err) {
    logger.error('[VideoScenes] 保存画布坐标失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_POSITIONS_FAILED', message: '保存画布坐标失败' } });
  }
});

// 更新分镜
router.patch('/:projectId/scenes/:sceneId', requireUser, async (req, res) => {
  try {
    const result = await sceneService.updateScene(req.params.sceneId, req.taskUser.userId, req.body || {});
    if (!result) return fail(res, 'SCENE_NOT_FOUND');
    if (result.error) return fail(res, result.error);
    res.json({ scene: result.scene });
  } catch (err) {
    logger.error('[VideoScenes] 更新失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_UPDATE_FAILED', message: '分镜更新失败' } });
  }
});

// 删除分镜
router.delete('/:projectId/scenes/:sceneId', requireUser, async (req, res) => {
  try {
    const ok = await sceneService.deleteScene(req.params.sceneId, req.taskUser.userId);
    if (!ok) return fail(res, 'SCENE_NOT_FOUND');
    res.json({ success: true });
  } catch (err) {
    logger.error('[VideoScenes] 删除失败', { error: err.message });
    res.status(500).json({ error: { code: 'SCENE_DELETE_FAILED', message: '分镜删除失败' } });
  }
});

module.exports = router;
