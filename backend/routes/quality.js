/**
 * D-04 质量检查接口
 * 挂载 /api：GET /quality/task-runs/:id, GET /quality/projects/:id
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const quality = require('../services/qualityService');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = { TASK_RUN_NOT_FOUND: [404, '任务运行不存在或无权访问'], PROJECT_NOT_FOUND: [404, '项目不存在或无权访问'] };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[Quality] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.get('/task-runs/:id', requireStudioUser, async (req, res) => {
  try { res.json(await quality.checkTaskRun(req.studioUser.userId, Number(req.params.id))); } catch (err) { handle(res, err, 'QUALITY_TASK_FAILED', '任务质量检查失败'); }
});
router.get('/projects/:id', requireStudioUser, async (req, res) => {
  try { res.json(await quality.checkProjectDelivery(req.studioUser.userId, Number(req.params.id))); } catch (err) { handle(res, err, 'QUALITY_PROJECT_FAILED', '项目质量检查失败'); }
});

module.exports = router;
