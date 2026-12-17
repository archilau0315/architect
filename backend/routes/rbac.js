/**
 * RBAC-01 项目成员管理接口
 * 挂载 /api：
 *   GET    /projects/:id/members
 *   POST   /projects/:id/members { email | userId, role }
 *   PATCH  /projects/:id/members/:userId { role }
 *   DELETE /projects/:id/members/:userId
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const rbac = require('../services/rbacService');
const flags = require('../services/featureFlags');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = {
    PROJECT_NOT_FOUND: [404, '项目不存在或无权访问'], RBAC_FORBIDDEN: [403, '当前角色无权执行该操作'],
    MEMBER_EXISTS: [409, '用户已是项目成员'], USER_NOT_FOUND: [404, '邀请的用户不存在'],
    MEMBER_NOT_FOUND: [404, '成员不存在'], LAST_OWNER: [409, '项目至少保留一个 owner'],
    VALIDATION_FAILED: [400, '参数不合法']
  };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[RBAC] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.get('/rbac/status', requireStudioUser, async (req, res) => {
  res.json({ enabled: flags.isEnabled('RBAC') });
});

router.get('/projects/:id/members', requireStudioUser, async (req, res) => {
  try { res.json({ members: await rbac.listMembers(req.studioUser.userId, Number(req.params.id)) }); }
  catch (err) { handle(res, err, 'RBAC_MEMBER_LIST_FAILED', '成员列表加载失败'); }
});

router.post('/projects/:id/members', requireStudioUser, async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await rbac.addMember(req.studioUser.userId, Number(req.params.id), {
      email: body.email || null, userId: body.userId || null, role: body.role || 'viewer'
    }));
  } catch (err) { handle(res, err, 'RBAC_MEMBER_ADD_FAILED', '邀请成员失败'); }
});

router.patch('/projects/:id/members/:userId', requireStudioUser, async (req, res) => {
  try { res.json(await rbac.updateMemberRole(req.studioUser.userId, Number(req.params.id), req.params.userId, req.body?.role)); }
  catch (err) { handle(res, err, 'RBAC_MEMBER_UPDATE_FAILED', '更新成员角色失败'); }
});

router.delete('/projects/:id/members/:userId', requireStudioUser, async (req, res) => {
  try { res.json(await rbac.removeMember(req.studioUser.userId, Number(req.params.id), req.params.userId)); }
  catch (err) { handle(res, err, 'RBAC_MEMBER_REMOVE_FAILED', '移除成员失败'); }
});

module.exports = router;
