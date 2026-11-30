/**
 * 视频拼接导出（异步任务模式）
 * POST /jobs                 创建任务，立即返回 jobId（202）
 * GET  /jobs/:id             查询进度（status/stage/progress/total/done/error/downloadUrl）
 * DELETE /jobs/:id           取消任务
 * POST /jobs/:id/retry       失败/取消后重试
 * GET  /jobs/:id/download    下载成片（需与创建者同身份，文件保留 24 小时）
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const {
  normalizeUrls,
  normalizeSpec,
  buildOwnerKey,
  getUserTier,
  isNoWatermarkTier,
  getQuota,
  createJob,
  listJobs,
  getJob,
  getJobRow,
  cancelJob,
  retryJob,
  diskStatus,
  getStats
} = require('../services/videoExportJobService');
const { saveBgm, resolveBgm, MAX_BGM_BYTES } = require('../services/videoExportBgm');
const { saveSubtitle, resolveSubtitle, MAX_SUBTITLE_BYTES } = require('../services/videoExportSubtitle');
const { saveCover, resolveCover, MAX_COVER_BYTES } = require('../services/videoExportCover');
const { saveEdge, resolveEdge, MAX_EDGE_BYTES } = require('../services/videoExportEdge');
const { createEdgeFromTemplate } = require('../services/videoExportEdgeTemplate');

const uploadBgmFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BGM_BYTES }
}).single('file');

const uploadCoverFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_COVER_BYTES }
}).single('file');

const uploadEdgeFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_EDGE_BYTES }
}).single('file');

// 导出盘健康状态，供外部监控探活（不暴露路径）
router.get('/health', (req, res) => {
  res.json(diskStatus());
});

// 运行指标：近 N 天成功率、平均/P95 耗时、失败原因 Top、队列与磁盘
router.get('/stats', async (req, res) => {
  try {
    res.json(await getStats(req.query?.days));
  } catch (err) {
    console.error('[videoMerge]', err);
    res.status(500).json({ error: '查询指标失败 / Failed to load stats' });
  }
});

// 当日导出配额（前端导出弹窗展示剩余次数）
router.get('/usage', async (req, res) => {
  try {
    const ownerKey = buildOwnerKey(req);
    const tier = await getUserTier(req);
    res.json(await getQuota(ownerKey, tier));
  } catch (err) {
    console.error('[videoMerge]', err);
    res.status(500).json({ error: '查询配额失败 / Failed to load quota' });
  }
});

// 导出历史：按归属返回最近任务，支持重新下载/重试
router.get('/jobs', async (req, res) => {
  try {
    res.json({ jobs: await listJobs(buildOwnerKey(req), req.query?.limit) });
  } catch (err) {
    console.error('[videoMerge]', err);
    res.status(500).json({ error: '查询历史失败 / Failed to load history' });
  }
});

// 上传背景音乐（P1-2）：仅支持 mp3 / m4a / wav，最大 20MB，仅本人任务可用
router.post('/bgm', (req, res) => {
  uploadBgmFile(req, res, (err) => {
    if (err) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? '背景音乐不能超过 20MB / BGM must be under 20MB'
          : (err.message || '上传失败 / Upload failed')
      });
    }
    try {
      const result = saveBgm({
        ownerKey: buildOwnerKey(req),
        buffer: req.file?.buffer,
        mime: req.file?.mimetype,
        originalName: req.file?.originalname
      });
      res.json(result);
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message || '上传失败 / Upload failed' });
    }
  });
});

// 上传字幕（P1-2）：接收 SRT 文本，最大 512KB，仅本人任务可用
router.post('/subtitle', (req, res) => {
  try {
    // SRT 中的 "-->" 会被全局 SQL 注入中间件误判，前端统一用 base64 传输
    const body = req.body || {};
    const content = typeof body.contentBase64 === 'string'
      ? Buffer.from(body.contentBase64, 'base64').toString('utf8')
      : body.content;
    if (typeof content === 'string' && Buffer.byteLength(content, 'utf8') > MAX_SUBTITLE_BYTES) {
      return res.status(413).json({ error: '字幕文件不能超过 512KB / Subtitle must be under 512KB' });
    }
    const result = saveSubtitle({
      ownerKey: buildOwnerKey(req),
      name: body.name,
      content
    });
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || '上传失败 / Upload failed' });
  }
});

// 上传封面（P1-2）：仅支持 jpg / png / webp，最大 5MB，仅本人任务可用
router.post('/cover', (req, res) => {
  uploadCoverFile(req, res, (err) => {
    if (err) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? '封面不能超过 5MB / Cover must be under 5MB'
          : (err.message || '上传失败 / Upload failed')
      });
    }
    try {
      const result = saveCover({
        ownerKey: buildOwnerKey(req),
        buffer: req.file?.buffer,
        mime: req.file?.mimetype,
        originalName: req.file?.originalname
      });
      res.json(result);
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message || '上传失败 / Upload failed' });
    }
  });
});

// 上传片头/片尾（P1-2）：mp4 / mov / m4v / webm，最大 30MB，仅本人任务可用
router.post('/edge', (req, res) => {
  uploadEdgeFile(req, res, (err) => {
    if (err) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? '片头片尾不能超过 30MB / Intro/outro must be under 30MB'
          : (err.message || '上传失败 / Upload failed')
      });
    }
    try {
      const result = saveEdge({
        ownerKey: buildOwnerKey(req),
        buffer: req.file?.buffer,
        mime: req.file?.mimetype,
        originalName: req.file?.originalname
      });
      res.json(result);
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message || '上传失败 / Upload failed' });
    }
  });
});

// 模板化生成片头/片尾（P1-2）：选择内置模板 + 标题，服务端生成 3 秒标题卡
router.post('/edge-template', async (req, res) => {
  try {
    const result = await createEdgeFromTemplate({
      ownerKey: buildOwnerKey(req),
      templateId: req.body?.template,
      title: req.body?.title,
      subtitle: req.body?.subtitle
    });
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || '生成失败 / Generation failed' });
  }
});

router.post('/jobs', async (req, res) => {
  try {
    const urls = normalizeUrls(req.body?.urls);
    const ownerKey = buildOwnerKey(req);
    const tier = await getUserTier(req);
    // 只有具备无水印权限的会员才能去掉水印，其余一律加水印
    const watermark = req.body?.watermark === false ? !isNoWatermarkTier(tier) : true;
    // 规格白名单 + 会员上限校验（free/basic 最高 720P）
    const spec = normalizeSpec(req.body?.spec, tier);
    // 背景音乐可选：必须是当前归属上传且未过期的文件
    let bgm = null;
    if (req.body?.bgm?.id) {
      const resolved = resolveBgm(ownerKey, req.body.bgm.id);
      if (!resolved) {
        return res.status(400).json({ error: '背景音乐已过期，请重新上传 / BGM expired, please upload again' });
      }
      bgm = { ...resolved, volume: req.body.bgm.volume };
    }
    // 字幕可选：必须是当前归属上传且未过期的 SRT
    let subtitle = null;
    if (req.body?.subtitle?.id) {
      const resolved = resolveSubtitle(ownerKey, req.body.subtitle.id);
      if (!resolved) {
        return res.status(400).json({ error: '字幕已过期，请重新上传 / Subtitle expired, please upload again' });
      }
      subtitle = resolved;
    }
    // 封面可选：必须是当前归属上传且未过期的图片；不传则成片后自动截取首帧
    let cover = null;
    if (req.body?.cover?.id) {
      const resolved = resolveCover(ownerKey, req.body.cover.id);
      if (!resolved) {
        return res.status(400).json({ error: '封面已过期，请重新上传 / Cover expired, please upload again' });
      }
      cover = resolved;
    }
    // 片头片尾可选：必须是当前归属上传且未过期的视频（时长上限在创建任务时校验）
    let intro = null;
    let outro = null;
    if (req.body?.intro?.id) {
      intro = resolveEdge(ownerKey, req.body.intro.id);
      if (!intro) {
        return res.status(400).json({ error: '片头已过期，请重新上传 / Intro expired, please upload again' });
      }
    }
    if (req.body?.outro?.id) {
      outro = resolveEdge(ownerKey, req.body.outro.id);
      if (!outro) {
        return res.status(400).json({ error: '片尾已过期，请重新上传 / Outro expired, please upload again' });
      }
    }
    const job = await createJob({ urls, watermark, ownerKey, tier, spec, bgm, subtitle, cover, intro, outro });
    res.status(202).json(job);
  } catch (err) {
    const body = { error: err.message || '创建任务失败 / Failed to create job' };
    if (err.quota) body.usage = err.quota;
    res.status(err.status || 500).json(body);
  }
});

router.get('/jobs/:id', async (req, res) => {
  try {
    const job = await getJob(req.params.id, buildOwnerKey(req));
    if (!job) return res.status(404).json({ error: '任务不存在 / Job not found' });
    res.json(job);
  } catch (err) {
    console.error('[videoMerge]', err);
    res.status(500).json({ error: '查询失败 / Query failed' });
  }
});

router.delete('/jobs/:id', async (req, res) => {
  try {
    const job = await cancelJob(req.params.id, buildOwnerKey(req));
    if (!job) return res.status(404).json({ error: '任务不存在 / Job not found' });
    res.json(job);
  } catch (err) {
    console.error('[videoMerge]', err);
    res.status(500).json({ error: '取消失败 / Cancel failed' });
  }
});

router.post('/jobs/:id/retry', async (req, res) => {
  try {
    const job = await retryJob(req.params.id, buildOwnerKey(req));
    if (!job) return res.status(404).json({ error: '任务不存在 / Job not found' });
    res.json(job);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || '重试失败 / Retry failed' });
  }
});

router.get('/jobs/:id/download', async (req, res) => {
  try {
    const row = await getJobRow(req.params.id, buildOwnerKey(req));
    if (!row) return res.status(404).json({ error: '任务不存在 / Job not found' });
    if (row.status !== 'done' || !row.file_path) {
      return res.status(409).json({ error: '任务尚未完成 / Job not finished' });
    }
    if (!fs.existsSync(row.file_path)) {
      return res.status(410).json({ error: '文件已过期，请重新导出 / File expired' });
    }
    res.download(row.file_path, `Architect_Sequence_${Date.now()}${path.extname(row.file_path) || '.mp4'}`);
  } catch (err) {
    console.error('[videoMerge]', err);
    if (!res.headersSent) res.status(500).json({ error: '下载失败 / Download failed' });
  }
});

router.get('/jobs/:id/cover', async (req, res) => {
  try {
    const row = await getJobRow(req.params.id, buildOwnerKey(req));
    if (!row) return res.status(404).json({ error: '任务不存在 / Job not found' });
    if (row.status !== 'done' || !row.cover_path) {
      return res.status(409).json({ error: '封面尚未生成 / Cover not ready' });
    }
    if (!fs.existsSync(row.cover_path)) {
      return res.status(410).json({ error: '封面已过期，请重新导出 / Cover expired' });
    }
    res.sendFile(row.cover_path);
  } catch (err) {
    console.error('[videoMerge]', err);
    if (!res.headersSent) res.status(500).json({ error: '下载失败 / Download failed' });
  }
});

module.exports = router;
