/**
 * B-08 交付版本与 G3
 * 挂载 /api：
 *   GET  /projects/:id/delivery
 *   POST /projects/:id/delivery/g3
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const delivery = require('../services/deliveryService');

function handle(res, err) {
  const map = { PROJECT_NOT_FOUND: 404, VALIDATION_FAILED: 400, VERSION_CONFLICT: 409 };
  res.status(map[err.code] || 500).json({
    error: { code: err.code || 'DELIVERY_ERROR', message: err.message || '请求失败', details: err.details || undefined }
  });
}

router.get('/projects/:id/delivery', requireStudioUser, async (req, res) => {
  try {
    res.json(await delivery.getDeliveryState(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err);
  }
});

router.post('/projects/:id/delivery/g3', requireStudioUser, async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await delivery.approveG3(req.studioUser.userId, Number(req.params.id), {
      versionIds: Array.isArray(body.versionIds) ? body.versionIds : null,
      comment: body.comment || ''
    }));
  } catch (err) {
    handle(res, err);
  }
});

module.exports = router;
