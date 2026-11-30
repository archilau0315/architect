const express = require('express');
const router = express.Router();
const videoTaskService = require('../services/videoTaskService');
const { logger } = require('../services/loggerService');

/**
 * 视频任务查询接口（P1-A）
 * 只读、只返回当前登录用户的数据；身份只从 Session 解析，不接受请求体 userId。
 * 挂载路径：/api/ph8/video-tasks（必须先于通用 /api/ph8 路由加载）
 */

function resolveSessionUser(req) {
  const token = req.headers['x-session-token'] || req.query.sessionToken || req.body?.sessionToken;
  if (!token) return null;
  try {
    let data;
    if (typeof token === 'string' && token.trim().startsWith('{')) {
      data = JSON.parse(token);
    } else {
      data = JSON.parse(Buffer.from(token, 'base64').toString('utf-8'));
    }
    const userId = data.user_id || data.userId || data.email;
    if (!userId) return null;
    return { userId, email: data.email || null };
  } catch {
    return null;
  }
}

function requireUser(req, res, next) {
  const user = resolveSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: '未提供有效的用户身份信息' } });
  }
  req.taskUser = user;
  next();
}

// 任务列表
router.get('/', requireUser, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = parseInt(req.query.offset, 10) || 0;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const tasks = await videoTaskService.listTasks(req.taskUser.userId, { limit, offset, status });
    res.json({ tasks, limit, offset });
  } catch (err) {
    logger.error('[VideoTasks] 列表查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'TASK_LIST_FAILED', message: '任务列表查询失败' } });
  }
});

// 任务详情
router.get('/:taskId', requireUser, async (req, res) => {
  try {
    const task = await videoTaskService.getTask(req.params.taskId, req.taskUser.userId);
    if (!task) {
      return res.status(404).json({ error: { code: 'TASK_NOT_FOUND', message: '任务不存在或无权访问' } });
    }
    res.json({ task });
  } catch (err) {
    logger.error('[VideoTasks] 详情查询失败', { error: err.message });
    res.status(500).json({ error: { code: 'TASK_DETAIL_FAILED', message: '任务详情查询失败' } });
  }
});

module.exports = router;
module.exports.resolveSessionUser = resolveSessionUser;
module.exports.requireUser = requireUser;
