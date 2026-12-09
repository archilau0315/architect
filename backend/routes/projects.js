/**
 * 项目空间接口
 * 挂载：/api/projects
 */
const express = require('express');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const projects = require('../services/projectsService');
const { saveBuffer, publicUrl } = require('../services/studioAssets');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function handle(res, err, code, fallback) {
  const map = {
    NAME_REQUIRED: [400, '请填写项目名称'],
    PROJECT_NOT_FOUND: [404, '项目不存在或无权访问'],
    NOTHING_TO_UPDATE: [400, '没有可更新的字段']
  };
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
  try {
    res.json(await projects.create(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'PROJECT_CREATE_FAILED', '新建项目失败');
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

// multer 错误
router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'FILE_TOO_LARGE', '文件不能超过 10MB');
  if (err) {
    console.error('[Projects] 上传失败:', err.message);
    return fail(res, 500, 'UPLOAD_FAILED', '上传失败');
  }
  next();
});

module.exports = router;
