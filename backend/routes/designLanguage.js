/**
 * 设计语言库接口（E6）
 * 挂载：/api/design-languages
 * 说明：列表/保存/删除 + 解析（把公司语言与项目分支合并后的结果给前端预览）
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const designLanguage = require('../services/designLanguageService');

function fail(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

function handle(res, err, fallbackCode, fallbackMessage) {
  const code = err && err.code;
  if (code === 'NAME_REQUIRED') return fail(res, 400, code, err.message);
  if (code === 'LANGUAGE_NOT_FOUND') return fail(res, 404, code, err.message);
  if (code === 'LANGUAGE_TABLE_MISSING') return fail(res, 503, code, err.message);
  console.error(`[DesignLanguage] ${fallbackMessage}:`, err);
  return fail(res, 500, fallbackCode, fallbackMessage);
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    const projectId = req.query.projectId ? Number(req.query.projectId) : null;
    const languages = await designLanguage.listLanguages(req.studioUser.userId, { projectId });
    res.json({ languages });
  } catch (err) {
    handle(res, err, 'LANGUAGE_LIST_FAILED', '设计语言加载失败');
  }
});

router.get('/resolve', requireStudioUser, async (req, res) => {
  try {
    const resolved = await designLanguage.resolve(req.studioUser.userId, {
      projectId: req.query.projectId ? Number(req.query.projectId) : null,
      languageId: req.query.languageId ? Number(req.query.languageId) : null
    });
    if (!resolved) return res.json({ language: null, promptPrefix: '', checklist: [] });
    res.json({
      language: resolved,
      promptPrefix: designLanguage.toPromptPrefix(resolved),
      checklist: designLanguage.toChecklist(resolved)
    });
  } catch (err) {
    handle(res, err, 'LANGUAGE_RESOLVE_FAILED', '设计语言解析失败');
  }
});

router.post('/', requireStudioUser, async (req, res) => {
  try {
    const result = await designLanguage.saveLanguage(req.studioUser.userId, req.body || {});
    res.json(result);
  } catch (err) {
    handle(res, err, 'LANGUAGE_SAVE_FAILED', '设计语言保存失败');
  }
});

router.patch('/:id', requireStudioUser, async (req, res) => {
  try {
    const result = await designLanguage.saveLanguage(req.studioUser.userId, { ...(req.body || {}), id: Number(req.params.id) });
    res.json(result);
  } catch (err) {
    handle(res, err, 'LANGUAGE_SAVE_FAILED', '设计语言保存失败');
  }
});

router.delete('/:id', requireStudioUser, async (req, res) => {
  try {
    await designLanguage.deleteLanguage(req.studioUser.userId, Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'LANGUAGE_DELETE_FAILED', '设计语言删除失败');
  }
});

module.exports = router;
