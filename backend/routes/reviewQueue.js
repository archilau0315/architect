/**
 * D-04 审核工作台接口
 * 挂载 /api/review-queue：
 *   GET  /?projectId=...
 *   POST /tasks/:id/decide
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const review = require('../services/reviewService');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = { VALIDATION_FAILED: [400, '审核参数不合法'], ITEM_NOT_FOUND: [404, '任务项不存在或无权访问'], RBAC_FORBIDDEN: [403, '只有项目 owner 或 reviewer 可以审核'], SELF_REVIEW_FORBIDDEN: [403, '提交人不能审批自己的提交'] };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[ReviewQueue] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    res.json(await review.listReviewQueue(req.studioUser.userId, req.query.projectId ? Number(req.query.projectId) : null));
  } catch (err) { handle(res, err, 'REVIEW_QUEUE_FAILED', '审核队列加载失败'); }
});

router.post('/tasks/:id/decide', requireStudioUser, async (req, res) => {
  try {
    res.json(await review.decideTaskItem(req.studioUser.userId, Number(req.params.id), {
      decision: req.body?.decision || 'approve',
      comment: req.body?.comment || ''
    }));
  } catch (err) { handle(res, err, 'REVIEW_DECIDE_FAILED', '审核操作失败'); }
});

module.exports = router;
