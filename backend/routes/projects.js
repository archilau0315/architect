/**
 * 项目空间接口
 * 挂载：/api/projects
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const projects = require('../services/projectsService');
const vision = require('../services/visionService');
const jobRunner = require('../services/jobRunner');
const { assertAllowed, allowedRoots } = require('../services/knowledgeImportService');
const { saveBuffer, publicUrl, STUDIO_DIR } = require('../services/studioAssets');
const db = require('../db');
const nativeFolder = require('../services/nativeFolder');
const { listTemplates } = require('../services/templateService');
const { buildProjectZip } = require('../services/projectExportService');
const flags = require('../services/featureFlags');
const delivery = require('../services/deliveryService');
const sourceGrants = require('../services/sourceGrantService');
const rbac = require('../services/rbacService');

const isLocalRequest = (req) => {
  const ip = String(req.ip || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip.endsWith('127.0.0.1');
};

const allowLocalFs = (req) => {
  const host = String(req.hostname || '');
  const local = isLocalRequest(req) || host === '127.0.0.1' || host === 'localhost' || process.env.ALLOW_NATIVE_PICKER === 'true';
  if (!local) return false;
  if (process.env.ALLOW_LOCAL_FS === 'true') return true;
  return process.env.NODE_ENV !== 'production';
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function handle(res, err, code, fallback) {
  const map = {
    NAME_REQUIRED: [400, '请填写项目名称'],
    PROJECT_NOT_FOUND: [404, '项目不存在或无权访问'],
    NOTHING_TO_UPDATE: [400, '没有可更新的字段'],
    NO_PLAN: [400, '还没有上传现状地形图'],
    PDF_UNSUPPORTED: [400, 'PDF 地形图暂不能直接解读，请上传图片版'],
    NO_VISION_MODEL: [400, '没有可用的视觉模型，请配置支持识图的 Key'],
    FILE_MISSING: [404, '地形图文件不存在，请重新上传'],
    EMPTY_ANALYSIS: [502, '模型没有返回解读内容'],
    PATH_NOT_ALLOWED: [400, '该目录不在允许范围（IMPORT_ROOTS）内'],
    PATH_NOT_FOUND: [400, '目录不存在'],
    NO_ROOT_PATH: [400, '项目还没有设置目录'],
    SOURCE_GRANT_REQUIRED: [403, '该目录尚未授权只读访问，请先创建目录授权'],
    PICK_TIMEOUT: [504, '选择文件夹超时'],
    PICK_FAILED: [500, '无法打开系统文件夹选择框'],
    UNSUPPORTED_PLATFORM: [501, '当前系统不支持系统文件夹选择']
  };
  if (err.code === 'CONSENT_REQUIRED') {
    return res.status(428).json({ error: { code: 'CONSENT_REQUIRED', message: err.message || '需要先确认数据外发', details: err.details || undefined } });
  }
  if (err.code === 'EGRESS_BLOCKED') {
    return res.status(403).json({ error: { code: 'EGRESS_BLOCKED', message: err.message || '出口策略拒绝', details: err.details || undefined } });
  }
  if (map[err.code]) return fail(res, map[err.code][0], err.code, map[err.code][1]);
  if (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR') {
    return fail(res, 503, 'PROJECTS_NOT_READY', '项目表尚未迁移，请先执行 database/p4_projects.sql');
  }
  console.error(`[Projects] ${code}:`, err.message);
  return fail(res, 500, code, fallback);
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    res.json({ projects: await projects.list(req.studioUser.userId) });
  } catch (err) {
    handle(res, err, 'PROJECT_LIST_FAILED', '项目列表加载失败');
  }
});

router.post('/', requireStudioUser, async (req, res) => {
  const rootPath = String(req.body?.rootPath || '').trim();
  if (rootPath) {
    try {
      assertAllowed(rootPath);
    } catch (err) {
      return handle(res, err, 'PROJECT_CREATE_FAILED', '新建项目失败');
    }
  }
  try {
    res.json(await projects.create(req.studioUser.userId, { ...req.body, rootPath }));
  } catch (err) {
    handle(res, err, 'PROJECT_CREATE_FAILED', '新建项目失败');
  }
});

// 目录浏览（仅白名单范围，只列子目录）
router.get('/templates', requireStudioUser, (req, res) => {
  res.json({ templates: listTemplates() });
});

router.get('/browse', requireStudioUser, async (req, res) => {
  if (!allowLocalFs(req)) return fail(res, 403, 'LOCAL_FS_DISABLED', '本地目录功能仅限本机使用');
  try {
    const roots = allowedRoots();
    const target = String(req.query.path || '').trim();
    const resolved = assertAllowed(target || roots[0]);
    const dirs = fs.readdirSync(resolved, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !entry.name.startsWith('$'))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
      .slice(0, 200)
      .map((entry) => ({ name: entry.name, path: path.join(resolved, entry.name) }));

    const parent = roots.some((root) => resolved === root) ? null : path.dirname(resolved);
    res.json({ path: resolved, parent, roots, dirs });
  } catch (err) {
    handle(res, err, 'PROJECT_BROWSE_FAILED', '目录读取失败');
  }
});

// 新建文件夹（受限在白名单盘符内）
router.post('/mkdir', requireStudioUser, async (req, res) => {
  if (!allowLocalFs(req)) return fail(res, 403, 'LOCAL_FS_DISABLED', '本地目录功能仅限本机使用');
  const parent = String(req.body?.parent || '').trim();
  const name = String(req.body?.name || '').trim();
  if (!/^[^\\/:*?"<>|]{1,80}$/.test(name)) {
    return fail(res, 400, 'NAME_INVALID', '文件夹名称不合法');
  }
  try {
    const base = assertAllowed(parent);
    const target = path.join(base, name);
    if (fs.existsSync(target)) return fail(res, 409, 'FOLDER_EXISTS', '同名文件夹已存在');
    fs.mkdirSync(target);
    res.json({ path: target });
  } catch (err) {
    handle(res, err, 'MKDIR_FAILED', '新建文件夹失败');
  }
});

// 系统原生文件夹选择（仅本机）
router.post('/pick-folder', requireStudioUser, async (req, res) => {
  if (!allowLocalFs(req)) return fail(res, 403, 'LOCAL_FS_DISABLED', '本地目录功能仅限本机使用');
  try {
    const picked = await nativeFolder.pickFolder();
    if (!picked) return res.json({ path: null, cancelled: true });
    const resolved = assertAllowed(picked);
    res.json({ path: resolved, cancelled: false });
  } catch (err) {
    handle(res, err, 'PICK_FOLDER_FAILED', '选择文件夹失败');
  }
});

// 在资源管理器中打开
router.post('/open-folder', requireStudioUser, async (req, res) => {
  if (!allowLocalFs(req)) return fail(res, 403, 'LOCAL_FS_DISABLED', '本地目录功能仅限本机使用');
  try {
    const dir = String(req.body?.path || '').trim();
    const resolved = assertAllowed(dir);
    nativeFolder.openFolder(resolved);
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'OPEN_FOLDER_FAILED', '打开文件夹失败');
  }
});

// RBAC-02：项目路由成员鉴权（开关关闭时跳过）
router.use('/:id', requireStudioUser, async (req, res, next) => {
  if (!flags.isEnabled('RBAC')) return next();
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId)) return next();
  let action = 'edit';
  if (req.method === 'GET') action = 'view';
  else if (req.method === 'DELETE') action = 'delete';
  else if (String(req.path).endsWith('/export')) action = 'export';
  const roles = action === 'view' ? [] : action === 'edit' ? ['owner', 'editor'] : ['owner'];
  try {
    await rbac.requireProjectRole(req.studioUser.userId, projectId, roles);
    next();
  } catch (err) {
    if (err.code === 'PROJECT_NOT_FOUND') return res.status(404).json({ error: { code: 'RBAC_FORBIDDEN', message: '项目不存在或无权访问' } });
    return res.status(403).json({ error: { code: err.code || 'RBAC_FORBIDDEN', message: err.message || '无权执行该操作' } });
  }
});

router.get('/:id', requireStudioUser, async (req, res) => {
  try {
    res.json({ project: await projects.get(req.studioUser.userId, Number(req.params.id)) });
  } catch (err) {
    handle(res, err, 'PROJECT_READ_FAILED', '项目读取失败');
  }
});

router.patch('/:id', requireStudioUser, async (req, res) => {
  if (typeof req.body?.rootPath === 'string' && req.body.rootPath.trim()) {
    try {
      assertAllowed(req.body.rootPath);
    } catch (err) {
      return handle(res, err, 'PROJECT_UPDATE_FAILED', '项目更新失败');
    }
  }
  try {
    await projects.update(req.studioUser.userId, Number(req.params.id), req.body || {});
    res.json({ success: true });
  } catch (err) {
    handle(res, err, 'PROJECT_UPDATE_FAILED', '项目更新失败');
  }
});

// 上传现状地形图（图片或 PDF）
router.post('/:id/master-plan', requireStudioUser, upload.single('file'), async (req, res) => {
  if (!req.file) return fail(res, 400, 'FILE_REQUIRED', '请选择现状地形图文件');
  const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!allowed.includes(ext)) return fail(res, 400, 'FILE_TYPE_INVALID', '现状现状地形图仅支持 jpg/png/webp/pdf');

  try {
    const filename = `project-${Number(req.params.id)}-${Date.now()}${ext}`;
    const url = saveBuffer(req.file.buffer, filename);
    await projects.setMasterPlan(req.studioUser.userId, Number(req.params.id), {
      url,
      name: req.file.originalname,
      mime: req.file.mimetype
    });
    res.json({ url, name: req.file.originalname, viewUrl: url || publicUrl(filename) });
  } catch (err) {
    handle(res, err, 'MASTER_PLAN_FAILED', '现状地形图上传失败');
  }
});

// 视觉模型解读现状地形图
router.post('/:id/analyze-site', requireStudioUser, async (req, res) => {
  try {
    const result = await vision.analyzeSite(req.studioUser.userId, Number(req.params.id));
    res.json(result);
  } catch (err) {
    handle(res, err, 'SITE_ANALYZE_FAILED', '地形图解读失败');
  }
});

// 从项目目录导入资料（后台任务）
router.post('/:id/import-docs', requireStudioUser, async (req, res) => {
  try {
    const project = await projects.get(req.studioUser.userId, Number(req.params.id));
    if (!project.rootPath) {
      throw Object.assign(new Error('项目还没有设置目录'), { code: 'NO_ROOT_PATH' });
    }
    assertAllowed(project.rootPath);
    if (flags.isEnabled('SOURCE_GRANTS')) {
      await sourceGrants.requireActiveGrant(req.studioUser.userId, project.id, project.rootPath);
    }

    const jobId = await jobRunner.createJob({
      userId: req.studioUser.userId,
      type: 'knowledge_import',
      providerKey: 'local',
      model: 'local',
      input: { path: project.rootPath, projectId: project.id, limit: 300 }
    });
    res.json({ jobId });
  } catch (err) {
    handle(res, err, 'PROJECT_IMPORT_FAILED', '导入失败');
  }
});

// multer 错误
router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'FILE_TOO_LARGE', '文件不能超过 10MB');
  if (err) {
    console.error('[Projects] 上传失败:', err.message);
    return fail(res, 500, 'UPLOAD_FAILED', '上传失败');
  }
  next();
});


// ---------------- 用户草图 ----------------
const parseJsonSafe = (value, fallback) => {
  if (!value) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
};

router.post('/:id/sketches', requireStudioUser, upload.single('file'), async (req, res) => {
  if (!req.file) return fail(res, 400, 'FILE_REQUIRED', '请选择草图文件');
  const ext = path.extname(req.file.originalname || '').toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) return fail(res, 400, 'FILE_TYPE_INVALID', '草图仅支持 jpg/png/webp');
  try {
    const userId = req.studioUser.userId;
    const [rows] = await db.query('SELECT sketches_json FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [req.params.id, userId]);
    if (rows.length === 0) return fail(res, 404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问');
    const list = parseJsonSafe(rows[0].sketches_json, []);
    const url = saveBuffer(req.file.buffer, `sketch-${req.params.id}-${Date.now()}${ext}`);
    list.push({ url, name: String(req.file.originalname || '草图').slice(0, 120), note: String(req.body?.note || '').slice(0, 300), visionText: '', createdAt: new Date().toISOString() });
    await db.query('UPDATE kbit_studio_projects SET sketches_json = ? WHERE id = ? AND user_id = ?', [JSON.stringify(list), req.params.id, userId]);
    res.json({ sketches: list });
  } catch (err) {
    handle(res, err, 'SKETCH_UPLOAD_FAILED', '草图上传失败');
  }
});

router.post('/:id/sketches/:index/analyze', requireStudioUser, async (req, res) => {
  try {
    const userId = req.studioUser.userId;
    const [rows] = await db.query('SELECT sketches_json FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [req.params.id, userId]);
    if (rows.length === 0) return fail(res, 404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问');
    const list = parseJsonSafe(rows[0].sketches_json, []);
    const entry = list[Number(req.params.index)];
    if (!entry) return fail(res, 404, 'SKETCH_NOT_FOUND', '草图不存在');
    const filename = path.basename(String(entry.url).split('?')[0]);
    const filePath = path.join(STUDIO_DIR, filename);
    if (!fs.existsSync(filePath)) return fail(res, 404, 'FILE_MISSING', '草图文件不存在，请重新上传');
    const ext = path.extname(filename).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const result = await vision.analyzeSketch(userId, fs.readFileSync(filePath), mime, Number(req.params.id));
    entry.visionText = result.text;
    await db.query('UPDATE kbit_studio_projects SET sketches_json = ? WHERE id = ? AND user_id = ?', [JSON.stringify(list), req.params.id, userId]);
    res.json({ visionText: result.text, model: result.model, sketches: list });
  } catch (err) {
    if (err.code === 'NO_VISION_MODEL' || err.code === 'EMPTY_ANALYSIS') return fail(res, 400, err.code, err.message);
    handle(res, err, 'SKETCH_ANALYZE_FAILED', '草图解读失败');
  }
});

router.delete('/:id/sketches/:index', requireStudioUser, async (req, res) => {
  try {
    const userId = req.studioUser.userId;
    const [rows] = await db.query('SELECT sketches_json FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [req.params.id, userId]);
    if (rows.length === 0) return fail(res, 404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问');
    const list = parseJsonSafe(rows[0].sketches_json, []);
    const index = Number(req.params.index);
    if (!list[index]) return fail(res, 404, 'SKETCH_NOT_FOUND', '草图不存在');
    const [removed] = list.splice(index, 1);
    await db.query('UPDATE kbit_studio_projects SET sketches_json = ? WHERE id = ? AND user_id = ?', [JSON.stringify(list), req.params.id, userId]);
    try {
      const file = path.join(STUDIO_DIR, path.basename(String(removed.url).split('?')[0]));
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch { /* 忽略文件删除 */ }
    res.json({ sketches: list });
  } catch (err) {
    handle(res, err, 'SKETCH_DELETE_FAILED', '草图删除失败');
  }
});


router.post('/:id/export', requireStudioUser, async (req, res) => {
  try {
    // B-08：DELIVERY_VERSIONS 开关开启时，有交付版本的项目必须 G3 通过才能导出
    if (flags.isEnabled('DELIVERY_VERSIONS')) {
      try {
        await delivery.assertExportAllowed(req.studioUser.userId, Number(req.params.id));
      } catch (gateErr) {
        if (gateErr.code === 'G3_REQUIRED') {
          return res.status(409).json({
            error: { code: 'G3_REQUIRED', message: gateErr.message, details: gateErr.details || undefined }
          });
        }
        throw gateErr;
      }
    }
    const { buffer, count } = await buildProjectZip(req.studioUser.userId, Number(req.params.id));
    const url = saveBuffer(buffer, `project-${req.params.id}-package-${Date.now()}.zip`);
    res.json({ url, files: count });
  } catch (err) {
    handle(res, err, 'PROJECT_EXPORT_FAILED', '交付包导出失败');
  }
});

module.exports = router;
