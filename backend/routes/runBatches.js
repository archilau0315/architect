/**
 * F-01A-01 任务链批量执行接口（挂载 /api）
 *   POST /briefs/:id/run-batch { maxTasks?, maxTokens? }
 *   GET  /briefs/:id/run-batches
 *   GET  /run-batches/:id
 *   POST /run-batches/:id/cancel
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const batches = require('../services/batchService');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = {
    VALIDATION_FAILED: [400, '参数不合法'],
    BRIEF_NOT_FOUND: [404, '任务单不存在或无权访问'],
    BATCH_NOT_FOUND: [404, '批次不存在或无权访问'],
    BATCH_ACTIVE: [409, '该任务单已有运行中的批次'],
    RBAC_FORBIDDEN: [403, '无权执行该操作']
  };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[RunBatches] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.post('/briefs/:id/run-batch', requireStudioUser, async (req, res) => {
  try {
    res.json(await batches.startBatch(req.studioUser.userId, Number(req.params.id), {
      maxTasks: req.body?.maxTasks, maxTokens: req.body?.maxTokens
    }));
  } catch (err) { handle(res, err, 'RUN_BATCH_START_FAILED', '任务链启动失败'); }
});

router.get('/briefs/:id/run-batches', requireStudioUser, async (req, res) => {
  try { res.json({ batches: await batches.listBatches(req.studioUser.userId, Number(req.params.id)) }); }
  catch (err) { handle(res, err, 'RUN_BATCH_LIST_FAILED', '批次列表加载失败'); }
});

router.get('/run-batches/:id', requireStudioUser, async (req, res) => {
  try { res.json(await batches.getBatch(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'RUN_BATCH_READ_FAILED', '批次读取失败'); }
});

router.post('/run-batches/:id/cancel', requireStudioUser, async (req, res) => {
  try { res.json(await batches.cancelBatch(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'RUN_BATCH_CANCEL_FAILED', '批次取消失败'); }
});

module.exports = router;
