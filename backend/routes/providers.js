/**
 * 厂商与模型清单接口（纯 BYOK）
 * 挂载：/api/providers
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const providerRegistry = require('../services/providerRegistry');
const modelCatalog = require('../services/modelCatalogService');
const { CUSTOM_PROVIDER_TEMPLATE } = require('../providers/catalog');

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

// 厂商列表（内置 + 自定义），附带密钥配置状态
router.get('/', requireStudioUser, async (req, res) => {
  try {
    const providers = await providerRegistry.listProviders(req.studioUser.userId);
    res.json({ providers, customTemplate: CUSTOM_PROVIDER_TEMPLATE });
  } catch (err) {
    console.error('[Providers] 列表查询失败:', err.message);
    res.status(500).json({ error: { code: 'PROVIDER_LIST_FAILED', message: '厂商列表加载失败，请确认数据库已迁移' } });
  }
});

// 用用户自己的 Key 拉取上游模型清单并缓存
router.post('/:providerKey/refresh-models', requireStudioUser, async (req, res) => {
  try {
    const result = await modelCatalog.refreshModels(req.studioUser.userId, req.params.providerKey);
    res.json(result);
  } catch (err) {
    const map = {
      PROVIDER_NOT_FOUND: [404, 'PROVIDER_NOT_FOUND', '厂商不存在'],
      KEY_NOT_CONFIGURED: [400, 'KEY_NOT_CONFIGURED', '请先为该厂商配置密钥'],
      NO_MODELS: [502, 'NO_MODELS', '上游没有返回模型清单'],
      UNAUTHORIZED: [401, 'UPSTREAM_UNAUTHORIZED', '密钥无效或已过期'],
      RATE_LIMITED: [429, 'UPSTREAM_RATE_LIMITED', '上游限流，请稍后重试']
    };
    const [status, code, message] = map[err.code] || [502, 'MODEL_LIST_FAILED', err.message || '拉取模型失败'];
    fail(res, status, code, message);
  }
});

// 新增自定义厂商（OpenAI 兼容）
router.post('/custom', requireStudioUser, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const baseUrl = String(req.body?.baseUrl || '').trim().replace(/\/+$/, '');
  if (!name) return fail(res, 400, 'NAME_REQUIRED', '请填写厂商名称');
  if (!/^https?:\/\//i.test(baseUrl)) return fail(res, 400, 'BASE_URL_INVALID', 'Base URL 必须以 http(s):// 开头');

  try {
    const provider = await providerRegistry.createCustomProvider({
      userId: req.studioUser.userId,
      name,
      baseUrl,
      models: req.body?.models
    });
    res.json({ provider });
  } catch (err) {
    console.error('[Providers] 自定义厂商创建失败:', err.message);
    res.status(500).json({ error: { code: 'CREATE_PROVIDER_FAILED', message: '自定义厂商创建失败' } });
  }
});

// 删除自定义厂商
router.delete('/custom/:providerKey', requireStudioUser, async (req, res) => {
  try {
    const ok = await providerRegistry.deleteCustomProvider(req.params.providerKey, req.studioUser.userId);
    if (!ok) return fail(res, 404, 'PROVIDER_NOT_FOUND', '自定义厂商不存在');
    res.json({ success: true });
  } catch (err) {
    console.error('[Providers] 删除自定义厂商失败:', err.message);
    res.status(500).json({ error: { code: 'DELETE_PROVIDER_FAILED', message: '删除失败' } });
  }
});

module.exports = router;
