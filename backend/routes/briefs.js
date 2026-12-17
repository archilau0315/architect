/**
 * 任务单接口
 * 挂载：/api/briefs
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const briefs = require('../services/briefService');

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function handle(res, err, code, fallback) {
  if (err.code === 'CONSENT_REQUIRED') {
    return res.status(428).json({ error: { code: 'CONSENT_REQUIRED', message: err.message || '需要先确认数据外发', details: err.details || undefined } });
  }
  if (err.code === 'EGRESS_BLOCKED') {
    return res.status(403).json({ error: { code: 'EGRESS_BLOCKED', message: err.message || '出口策略拒绝', details: err.details || undefined } });
  }
  const map = {
    TITLE_REQUIRED: [400, '请填写任务单标题'],
    BRIEF_NOT_FOUND: [404, '任务单不存在或无权访问'],
    ITEM_NOT_FOUND: [404, '任务项不存在或无权访问'],
    INVALID_STATUS: [400, '状态不合法'],
    INVALID_REVIEW: [400, '审核状态不合法'],
    INVALID_AGENT: [400, '员工不合法'],
    AGENT_NOT_FOUND: [404, '员工不存在或无权访问'],
    NOTHING_TO_UPDATE: [400, '没有可更新的字段'],
    DIRECTION_PENDING: [409, '方向尚未确认，请先在任务单确认方向'],
    GATE_PENDING: [409, '设计条件尚未确认（G1），请先在项目页确认设计 Brief']
  };
  if (map[err.code]) return fail(res, map[err.code][0], err.code, map[err.code][1]);
  if (err.code === 'ER_NO_SUCH_TABLE') {
    return fail(res, 503, 'BRIEFS_NOT_READY', '任务单表尚未迁移，请先执行 database/p2_agents_briefs.sql');
  }
  console.error(`[Briefs] ${code}:`, err.message);
  return fail(res, 500, code, fallback);
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    res.json({ briefs: await briefs.listBriefs(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'BRIEF_LIST_FAILED', '任务单加载失败');
  }
});

router.post('/', requireStudioUser, async (req, res) => {
  try {
    res.json(await briefs.createBrief(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'BRIEF_CREATE_FAILED', '新建任务单失败');
  }
});

router.get('/:id', requireStudioUser, async (req, res) => {
  try {
    res.json(await briefs.getBrief(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'BRIEF_READ_FAILED', '任务单读取失败');
  }
});

router.post('/:id/plan', requireStudioUser, async (req, res) => {
  try {
    res.json(await briefs.planBrief(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'BRIEF_PLAN_FAILED', '拆解失败');
  }
});

// 开始执行任务项（按员工绑定的模型建对话任务）
router.post('/items/:id/run', requireStudioUser, async (req, res) => {
  try {
    const result = await briefs.startItem(req.studioUser.userId, Number(req.params.id));
    res.json(result);
  } catch (err) {
    if (err.code === 'NO_MODEL') return fail(res, 400, 'NO_MODEL', '还没有可用的对话模型，请先配置 Key');
    handle(res, err, 'ITEM_RUN_FAILED', '执行失败');
  }
});

router.patch('/items/:id', requireStudioUser, async (req, res) => {
  try {
    await briefs.updateItem(req.studioUser.userId, Number(req.params.id), req.body || {});
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'ITEM_UPDATE_FAILED', '任务项更新失败');
  }
});

// 方向建议：生成 / 确认 / 拒绝
router.post('/:id/direction', requireStudioUser, async (req, res) => {
  try {
    res.json(await briefs.proposeDirection(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'DIRECTION_PROPOSE_FAILED', '方向建议生成失败');
  }
});

router.patch('/:id/direction', requireStudioUser, async (req, res) => {
  try {
    const approve = req.body?.status === 'approved';
    res.json(await briefs.decideDirection(req.studioUser.userId, Number(req.params.id), approve));
  } catch (err) {
    handle(res, err, 'DIRECTION_DECIDE_FAILED', '方向确认失败');
  }
});

// 一键执行所有待办任务项
router.post('/:id/run-all', requireStudioUser, async (req, res) => {
  try {
    res.json(await briefs.runAll(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    handle(res, err, 'BRIEF_RUN_ALL_FAILED', '一键执行失败');
  }
});

router.delete('/:id', requireStudioUser, async (req, res) => {
  try {
    await briefs.deleteBrief(req.studioUser.userId, Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'BRIEF_DELETE_FAILED', '删除任务单失败');
  }
});

module.exports = router;
