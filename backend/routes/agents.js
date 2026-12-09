/**
 * 数字员工接口
 * 挂载：/api/agents
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const agents = require('../services/agentService');

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function handle(res, err, code, fallback) {
  const map = {
    NAME_REQUIRED: [400, '请填写员工名称'],
    ROLE_REQUIRED: [400, '请填写职责'],
    NOTHING_TO_UPDATE: [400, '没有可更新的字段'],
    AGENT_NOT_FOUND: [404, '员工不存在或无权访问']
  };
  if (map[err.code]) return fail(res, map[err.code][0], err.code, map[err.code][1]);
  if (err.code === 'ER_NO_SUCH_TABLE') {
    return fail(res, 503, 'AGENTS_NOT_READY', '员工表尚未迁移，请先执行 database/p2_agents_briefs.sql');
  }
  console.error(`[Agents] ${code}:`, err.message);
  return fail(res, 500, code, fallback);
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    res.json({ agents: await agents.listAgents(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'AGENT_LIST_FAILED', '员工列表加载失败');
  }
});

router.post('/', requireStudioUser, async (req, res) => {
  try {
    res.json(await agents.createAgent(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'AGENT_CREATE_FAILED', '新建员工失败');
  }
});

router.patch('/:id', requireStudioUser, async (req, res) => {
  try {
    await agents.updateAgent(req.studioUser.userId, Number(req.params.id), req.body || {});
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'AGENT_UPDATE_FAILED', '更新员工失败');
  }
});

router.delete('/:id', requireStudioUser, async (req, res) => {
  try {
    await agents.deleteAgent(req.studioUser.userId, Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'AGENT_DELETE_FAILED', '删除员工失败');
  }
});

module.exports = router;
