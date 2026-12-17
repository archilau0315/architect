/**
 * F-01A-03 交付版本整理接口（挂载 /api）
 *   GET  /projects/:id/deliverables/current
 *   POST /projects/:id/deliverables/select-current
 *   POST /projects/:id/deliverables/regenerate { types?: ['pptx','html'] }
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const maintenance = require('../services/deliveryMaintenanceService');

function handle(res, err, code, message) {
  const map = {
    PROJECT_NOT_FOUND: [404, '项目不存在或无权访问'],
    RBAC_FORBIDDEN: [403, '无权执行该操作']
  };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[DeliveryMaintenance] ${code}:`, err.message);
  return res.status(500).json({ error: { code, message } });
}

router.get('/projects/:id/deliverables/current', requireStudioUser, async (req, res) => {
  try { res.json(await maintenance.getCurrentVersions(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'DELIVERY_CURRENT_FAILED', '当前交付版本加载失败'); }
});

router.post('/projects/:id/deliverables/select-current', requireStudioUser, async (req, res) => {
  try { res.json(await maintenance.selectCurrentVersions(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'DELIVERY_SELECT_FAILED', '交付版本整理失败'); }
});

router.post('/projects/:id/deliverables/regenerate', requireStudioUser, async (req, res) => {
  try {
    const types = Array.isArray(req.body?.types) && req.body.types.length ? req.body.types.filter((t) => ['pptx', 'html'].includes(t)) : ['pptx', 'html'];
    res.json(await maintenance.regenerateDeliverables(req.studioUser.userId, Number(req.params.id), { types }));
  } catch (err) { handle(res, err, 'DELIVERY_REGENERATE_FAILED', '交付物重建失败'); }
});

module.exports = router;
