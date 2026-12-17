/**
 * F-01A-M1 指标校核接口（挂载 /api）
 *   GET /projects/:id/metrics-check
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const metricsCheck = require('../services/metricsCheckService');

router.get('/projects/:id/metrics-check', requireStudioUser, async (req, res) => {
  try {
    res.json(await metricsCheck.checkProject(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    if (err.code === 'PROJECT_NOT_FOUND') return res.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: '项目不存在或无权访问' } });
    console.error('[MetricsCheck] failed:', err.message);
    res.status(500).json({ error: { code: 'METRICS_CHECK_FAILED', message: '指标校核失败' } });
  }
});

module.exports = router;
