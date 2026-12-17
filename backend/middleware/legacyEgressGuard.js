/**
 * B-06 旧版外部 API 保护：出口网关开启时，未接入网关的旧路径一律拒绝，避免绕过同意直接出网。
 * 出口网关关闭时保持旧行为（过渡期默认）。
 */
const flags = require('../services/featureFlags');

function legacyEgressGuard(req, res, next) {
  if (!flags.isEnabled('EGRESS_GATEWAY')) return next();
  return res.status(403).json({
    error: {
      code: 'EGRESS_BLOCKED',
      message: '旧版外部调用尚未接入出口网关，已禁用；请在 Studio 中重新发起任务'
    }
  });
}

module.exports = { legacyEgressGuard };
