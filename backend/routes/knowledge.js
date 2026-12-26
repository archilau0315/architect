/**
 * 知识库接口
 * 挂载：/api/knowledge（全部要求登录）
 */
const express = require('express');
const { extractSkillFromSource } = require('../services/skillExtractionService');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const knowledge = require('../services/knowledgeService');
const governance = require('../services/skillGovernanceService');
const flags = require('../services/featureFlags');
const { allowedRoots } = require('../services/knowledgeImportService');
const imageService = require('../services/knowledgeImageService');
const { STUDIO_DIR } = require('../services/studioAssets');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

/** multer 的错误不会进路由 try/catch，这里统一转成人话 */
function multerError(res, err) {
  if (err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'CONTENT_TOO_LARGE', '单个文件不能超过 100MB');
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return fail(res, 400, 'UPLOAD_FAILED', '一次最多上传 60 张图片');
  return fail(res, 400, 'UPLOAD_FAILED', `上传失败：${String(err.message || '').slice(0, 120)}`);
}
const uploadSingle = (req, res, next) =>
  upload.single('file')(req, res, (err) => (err ? multerError(res, err) : next()));
const uploadImages = (req, res, next) =>
  upload.array('files', 60)(req, res, (err) => (err ? multerError(res, err) : next()));

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = {
    CONTENT_REQUIRED: [400, '内容为空'],
    UNSUPPORTED_FILE: [400, '暂不支持该格式'],
    PARSE_FAILED: [422, '文件解析失败'],
    EMPTY_DOCUMENT: [422, '没有解析出文本，可能是扫描件或加密文件'],
    PDF_PARSER_MISSING: [503, '服务器未安装 PDF 解析组件'],
    CONTENT_TOO_LARGE: [413, '导入文本不能超过 10MB'],
    SOURCE_NOT_FOUND: [404, '来源不存在或无权访问'],
    QUERY_REQUIRED: [400, '请输入检索词'],
    QUERY_TOO_LONG: [400, '检索词过长'],
    NAME_REQUIRED: [400, '请填写技能名称'],
    SKILL_NOT_FOUND: [404, '技能不存在或无权访问'],
    SKILL_VERSION_NOT_FOUND: [404, '技能版本不存在或无权访问'],
    SKILL_REVIEW_FORBIDDEN: [403, '只有项目 owner 或 reviewer 可以审批技能版本'],
    SELF_REVIEW_FORBIDDEN: [403, '提交人或技能 owner 不能审批自己的提交'],
    SKILL_VERSION_REQUIRED: [409, '技能内容修改需先创建新版本并完成 G4 审核'],
    SKILL_CANDIDATE_NOT_FOUND: [404, '技能候选不存在或无权访问'],
    SKILL_STATE_INVALID: [409, '技能当前状态不可操作'],
    CANDIDATE_STATE_INVALID: [409, '技能候选当前状态不可操作'],
    SKILL_GOVERNANCE_REQUIRED: [409, '技能候选转正式技能需先开启 STUDIO_V2_SKILL_GOVERNANCE'],
    ASSET_NOT_FOUND: [404, '图片不存在或无权访问'],
    ASSET_FORBIDDEN: [403, '图片不在允许目录内'],
    ASSET_MISSING: [404, '图片文件不存在'],
    NOTHING_TO_UPDATE: [400, '没有可更新的字段']
  };
  if (err.code === 'CONSENT_REQUIRED') {
    return res.status(428).json({ error: { code: 'CONSENT_REQUIRED', message: err.message || '需要先确认数据外发', details: err.details || undefined } });
  }
  if (err.code === 'EGRESS_BLOCKED') {
    return res.status(403).json({ error: { code: 'EGRESS_BLOCKED', message: err.message || '出口策略拒绝', details: err.details || undefined } });
  }
  // 解析类错误优先用服务端给出的具体原因（页数、字符数、缺依赖），再退回内置文案
  if (map[err.code]) return fail(res, map[err.code][0], err.code, err.message || map[err.code][1]);
  if (err.code === 'ER_NO_SUCH_TABLE') {
    return fail(res, 503, 'KNOWLEDGE_NOT_READY', '知识表尚未迁移，请先执行 database/knowledge.sql');
  }
  console.error(`[Knowledge] ${fallbackCode}:`, err.message);
  return fail(res, 500, fallbackCode, fallbackMessage);
}

router.post('/sources', requireStudioUser, async (req, res) => {
  try {
    const result = await knowledge.ingestText({
      userId: req.studioUser.userId,
      projectId: req.body?.projectId || null,
      name: req.body?.name,
      kind: req.body?.kind || 'file',
      mime: req.body?.mime || null,
      content: req.body?.content
    });
    res.json(result);
  } catch (err) {
    handle(res, err, 'INGEST_FAILED', '导入失败');
  }
});

// 文件上传：pdf / docx / html / 文本，服务端解析后入库
router.post('/upload', requireStudioUser, uploadSingle, async (req, res) => {
  if (!req.file) return fail(res, 400, 'FILE_REQUIRED', '请选择要上传的文件');
  try {
    const result = await knowledge.ingestFile({
      userId: req.studioUser.userId,
      projectId: req.body?.projectId || null,
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mime: req.file.mimetype
    });
    res.json(result);
  } catch (err) {
    handle(res, err, 'INGEST_FAILED', '导入失败');
  }
});

/** 图片直传：一批图 → 一个图集，图名取文件名 */
router.post('/upload-images', requireStudioUser, uploadImages, async (req, res) => {
  try {
    const result = await imageService.ingestImages({
      userId: req.studioUser.userId,
      projectId: req.body?.projectId || null,
      files: req.files || [],
      grantId: req.grantId || null
    });
    res.json(result);
  } catch (err) {
    handle(res, err, 'UPLOAD_FAILED', '图片上传失败');
  }
});

router.get('/sources', requireStudioUser, async (req, res) => {
  try {
    const sources = await knowledge.listSources(req.studioUser.userId, req.query.projectId || null);
    res.json({ sources });
  } catch (err) {
    handle(res, err, 'SOURCE_LIST_FAILED', '来源列表加载失败');
  }
});

router.get('/sources/:id', requireStudioUser, async (req, res) => {
  try {
    const data = await knowledge.getSource(req.studioUser.userId, Number(req.params.id));
    res.json(data);
  } catch (err) {
    handle(res, err, 'SOURCE_READ_FAILED', '来源读取失败');
  }
});

// 读取关联图片（只读原路径，限制在白名单目录内）
router.get('/assets/:id/file', requireStudioUser, async (req, res) => {
  try {
    const asset = await knowledge.getAsset(req.studioUser.userId, Number(req.params.id));
    const resolved = path.resolve(asset.path);
    // 上传图片存在 uploads/studio 下；自定义 IMPORT_ROOTS 时也要放行
    const roots = allowedRoots().concat([STUDIO_DIR]);
    const allowed = roots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
    if (!allowed) return fail(res, 403, 'ASSET_FORBIDDEN', '图片不在允许目录内');
    if (!fs.existsSync(resolved)) return fail(res, 404, 'ASSET_MISSING', '图片文件不存在');

    res.setHeader('Content-Type', asset.mime || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    fs.createReadStream(resolved).pipe(res);
  } catch (err) {
    handle(res, err, 'ASSET_READ_FAILED', '图片读取失败');
  }
});

router.delete('/sources/:id', requireStudioUser, async (req, res) => {
  try {
    await knowledge.deleteSource(req.studioUser.userId, Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'SOURCE_DELETE_FAILED', '删除失败');
  }
});

router.get('/search', requireStudioUser, async (req, res) => {
  try {
    const data = await knowledge.search(req.studioUser.userId, req.query.q, req.query.projectId || null);
    res.json(data);
  } catch (err) {
    handle(res, err, 'SEARCH_FAILED', '检索失败');
  }
});

router.get('/skill-governance', requireStudioUser, async (req, res) => {
  res.json({ enabled: flags.isEnabled('SKILL_GOVERNANCE') });
});

router.post('/skills/extract', requireStudioUser, async (req, res) => {
  try {
    const sourceId = Number(req.body?.sourceId);
    if (!sourceId) throw Object.assign(new Error('缺少资料 ID'), { code: 'SOURCE_REQUIRED' });
    const result = await extractSkillFromSource(req.studioUser.userId, sourceId, req.body?.projectId || null);
    res.json(result);
  } catch (err) {
    handle(res, err, 'SKILL_EXTRACT_FAILED', '技能抽取失败');
  }
});

router.get('/skills', requireStudioUser, async (req, res) => {
  try {
    if (knowledge.ensureDefaults) await knowledge.ensureDefaults(req.studioUser.userId);
    const skills = await knowledge.listSkills(req.studioUser.userId);
    res.json({ skills });
  } catch (err) {
    handle(res, err, 'SKILL_LIST_FAILED', '技能列表加载失败');
  }
});

router.post('/skills', requireStudioUser, async (req, res) => {
  try {
    const result = await knowledge.createSkill(req.studioUser.userId, req.body || {});
    res.json(result);
  } catch (err) {
    handle(res, err, 'SKILL_CREATE_FAILED', '技能创建失败');
  }
});

router.patch('/skills/:id', requireStudioUser, async (req, res) => {
  try {
    await knowledge.updateSkill(req.studioUser.userId, Number(req.params.id), req.body || {});
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'SKILL_UPDATE_FAILED', '技能更新失败');
  }
});

router.delete('/skills/:id', requireStudioUser, async (req, res) => {
  try {
    await knowledge.deleteSkill(req.studioUser.userId, Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'SKILL_DELETE_FAILED', '技能删除失败');
  }
});

// multer 错误（如超过 10MB）
// C-03：技能版本与 G4 审批
router.get('/skills/metrics', requireStudioUser, async (req, res) => {
  try { res.json({ metrics: await governance.listSkillMetrics(req.studioUser.userId) }); }
  catch (err) { handle(res, err, 'SKILL_METRICS_FAILED', '技能指标加载失败'); }
});
router.post('/skills/:id/retire', requireStudioUser, async (req, res) => {
  try { res.json(await governance.retireSkill(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'SKILL_RETIRE_FAILED', '技能退役失败'); }
});
router.post('/skills/:id/restore', requireStudioUser, async (req, res) => {
  try { res.json(await governance.restoreSkill(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'SKILL_RESTORE_FAILED', '技能恢复失败'); }
});

router.get('/skills/:id/versions', requireStudioUser, async (req, res) => {
  try {
    res.json({ versions: await governance.listVersions(req.studioUser.userId, Number(req.params.id)) });
  } catch (err) { handle(res, err, 'SKILL_VERSION_LIST_FAILED', '技能版本加载失败'); }
});
router.post('/skills/:id/versions', requireStudioUser, async (req, res) => {
  try {
    res.json(await governance.createDraftVersion(req.studioUser.userId, Number(req.params.id), req.body || {}));
  } catch (err) { handle(res, err, 'SKILL_VERSION_CREATE_FAILED', '技能版本创建失败'); }
});
router.post('/skill-versions/:id/approve', requireStudioUser, async (req, res) => {
  try {
    res.json(await governance.approveVersion(req.studioUser.userId, Number(req.params.id), { comment: req.body?.comment || '' }));
  } catch (err) { handle(res, err, 'SKILL_VERSION_APPROVE_FAILED', '技能版本审批失败'); }
});
router.post('/skill-versions/:id/rollback', requireStudioUser, async (req, res) => {
  try {
    res.json(await governance.rollbackVersion(req.studioUser.userId, Number(req.params.id), req.body?.comment || ''));
  } catch (err) { handle(res, err, 'SKILL_VERSION_ROLLBACK_FAILED', '技能版本回滚失败'); }
});

// C-03：技能候选审核
router.get('/skill-candidates', requireStudioUser, async (req, res) => {
  try {
    res.json({ candidates: await governance.listCandidates(req.studioUser.userId, req.query.status || null) });
  } catch (err) { handle(res, err, 'SKILL_CANDIDATE_LIST_FAILED', '技能候选加载失败'); }
});
router.post('/skill-candidates/:id/submit', requireStudioUser, async (req, res) => {
  try {
    res.json(await governance.submitCandidate(req.studioUser.userId, Number(req.params.id)));
  } catch (err) { handle(res, err, 'SKILL_CANDIDATE_SUBMIT_FAILED', '技能候选提交失败'); }
});
router.post('/skill-candidates/:id/review', requireStudioUser, async (req, res) => {
  try {
    res.json(await governance.reviewCandidate(req.studioUser.userId, Number(req.params.id), {
      decision: req.body?.decision || 'approve',
      comment: req.body?.comment || ''
    }));
  } catch (err) { handle(res, err, 'SKILL_CANDIDATE_REVIEW_FAILED', '技能候选审核失败'); }
});

router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return fail(res, 413, 'FILE_TOO_LARGE', '文件不能超过 10MB');
  }
  if (err) {
    console.error('[Knowledge] 上传失败:', err.message);
    return fail(res, 500, 'UPLOAD_FAILED', '上传失败');
  }
  next();
});

module.exports = router;
