/**
 * 交付物接口
 * 挂载：/api/deliverables
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const deliverables = require('../services/deliverableService');

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function handle(res, err, code, fallback) {
  const map = {
    ITEM_NOT_FOUND: [404, '任务项不存在或无权访问'],
    NO_OUTPUT: [400, '该任务项还没有文本产物，先执行生成'],
    INVALID_TYPE: [400, '仅支持 pptx 或 html'],
    INVALID_REVIEW: [400, '审核状态不合法'],
    DELIVERABLE_NOT_FOUND: [404, '交付物不存在或无权访问'],
    GENERATE_FAILED: [502, '文件生成失败'],
    NO_FILE: [502, '生成结果缺少文件地址']
  };
  if (map[err.code]) return fail(res, map[err.code][0], err.code, map[err.code][1]);
  if (err.code === 'ER_NO_SUCH_TABLE') {
    return fail(res, 503, 'DELIVERABLES_NOT_READY', '交付物表尚未迁移，请先执行 database/p3_deliverables.sql');
  }
  console.error(`[Deliverables] ${code}:`, err.message);
  return fail(res, 500, code, fallback);
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    res.json({ deliverables: await deliverables.list(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'DELIVERABLE_LIST_FAILED', '交付物加载失败');
  }
});

router.post('/items/:id', requireStudioUser, async (req, res) => {
  try {
    const type = String(req.body?.type || 'pptx');
    const result = await deliverables.createFromItem(req.studioUser.userId, Number(req.params.id), type);
    res.json(result);
  } catch (err) {
    handle(res, err, 'DELIVERABLE_CREATE_FAILED', '生成交付物失败');
  }
});

router.patch('/:id', requireStudioUser, async (req, res) => {
  try {
    await deliverables.updateReview(req.studioUser.userId, Number(req.params.id), String(req.body?.reviewStatus || 'none'));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'DELIVERABLE_REVIEW_FAILED', '审核更新失败');
  }
});

module.exports = router;
