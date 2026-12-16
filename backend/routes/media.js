/**
 * 媒体能力接口：文生图 / 草图转效果图 / 线稿上色 / 总平上色 / 鸟瞰 / 照片改造 / 高清 / 反推提示词
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const media = require('../services/mediaService');
const { generateVideo } = require('../services/videoService');
const { generateAudio } = require('../services/audioService');
const db = require('../db');

function handle(res, err, code, fallback) {
  const map = {
    INVALID_OPERATION: [400, '不支持的图像操作'],
    REVERSE_PROMPT_FAILED: [400, '反推提示词失败，请检查视觉模型配置'],
    IMAGE_FAILED: [502, '图像生成失败，请稍后重试或检查模型配置'],
    MEDIA_QUOTA_EXCEEDED: [429, '今日出图额度已用完'],
    VIDEO_FAILED: [502, '视频生成失败，请稍后重试'],
    VIDEO_UNAVAILABLE: [400, '视频通道未启用'],
    AUDIO_FAILED: [502, '音频生成失败']
  };
  if (err.code === 'CONSENT_REQUIRED') {
    return res.status(428).json({ error: { code: 'CONSENT_REQUIRED', message: err.message || '需要先确认数据外发', details: err.details || undefined } });
  }
  if (err.code === 'EGRESS_BLOCKED') {
    return res.status(403).json({ error: { code: 'EGRESS_BLOCKED', message: err.message || '出口策略拒绝', details: err.details || undefined } });
  }
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  return res.status(500).json({ error: { code, message: err.message || fallback } });
}

router.get('/operations', requireStudioUser, (req, res) => {
  res.json({
    operations: Object.entries(media.OPERATIONS).map(([key, value]) => ({ key, label: value.label }))
  });
});

router.post('/generate', requireStudioUser, async (req, res) => {
  try {
    res.json(await media.generate(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'MEDIA_GENERATE_FAILED', '图像生成失败');
  }
});

router.post('/reverse-prompt', requireStudioUser, async (req, res) => {
  try {
    res.json(await media.reversePrompt(req.studioUser.userId, req.body?.imageUrl, req.body?.projectId || null));
  } catch (err) {
    handle(res, err, 'MEDIA_REVERSE_FAILED', '反推提示词失败');
  }
});


router.get('/project/:id', requireStudioUser, async (req, res) => {
  try {
    const mediaList = await media.listProjectMedia(req.studioUser.userId, Number(req.params.id));
    res.json({ media: mediaList });
  } catch (err) {
    res.status(500).json({ error: { code: 'MEDIA_LIST_FAILED', message: err.message || '媒体列表加载失败' } });
  }
});


router.get('/project/:id/graph', requireStudioUser, async (req, res) => {
  try {
    const userId = req.studioUser.userId;
    const mediaList = await media.listProjectMedia(userId, Number(req.params.id));
    const [rows] = await db.query('SELECT sketches_json FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [req.params.id, userId]);
    let sketches = [];
    try { sketches = rows[0]?.sketches_json ? JSON.parse(rows[0].sketches_json) : []; } catch { sketches = []; }
    const nodes = [
      ...sketches.map((sketch, index) => ({ id: `sketch-${index}`, type: 'sketch', url: sketch.url, title: sketch.name, prompt: sketch.visionText || sketch.note || '' })),
      ...mediaList.map((item) => ({ id: `media-${item.id}`, type: item.operation === 'video' ? 'video' : item.operation === 'audio' ? 'audio' : 'image', url: item.url, title: `${item.operation} · #${item.id}`, prompt: item.prompt || '', operation: item.operation }))
    ];
    const edges = mediaList
      .filter((item) => item.referenceUrl)
      .map((item) => ({ from: item.referenceUrl, to: item.url, kind: 'reference' }));
    res.json({ nodes, edges });
  } catch (err) {
    res.status(500).json({ error: { code: 'CANVAS_GRAPH_FAILED', message: err.message || '画布图谱加载失败' } });
  }
});


router.post('/video', requireStudioUser, async (req, res) => {
  try {
    res.json(await generateVideo(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'MEDIA_VIDEO_FAILED', '视频生成失败');
  }
});


router.get('/project/:id/ignored', requireStudioUser, async (req, res) => {
  try {
    const urls = await media.listIgnoredMedia(req.studioUser.userId, Number(req.params.id));
    res.json({ urls });
  } catch (err) {
    res.status(500).json({ error: { code: 'IGNORED_LIST_FAILED', message: err.message || '忽略列表加载失败' } });
  }
});

router.post('/project/:id/ignored', requireStudioUser, async (req, res) => {
  try {
    const urls = await media.ignoreMedia(req.studioUser.userId, Number(req.params.id), req.body?.urls);
    res.json({ urls });
  } catch (err) {
    res.status(500).json({ error: { code: 'IGNORE_FAILED', message: err.message || '忽略失败' } });
  }
});

router.delete('/project/:id/ignored', requireStudioUser, async (req, res) => {
  try {
    const urls = await media.clearIgnoredMedia(req.studioUser.userId, Number(req.params.id));
    res.json({ urls });
  } catch (err) {
    res.status(500).json({ error: { code: 'IGNORE_CLEAR_FAILED', message: err.message || '恢复失败' } });
  }
});


router.post('/audio', requireStudioUser, async (req, res) => {
  try {
    res.json(await generateAudio(req.studioUser.userId, req.body || {}));
  } catch (err) {
    handle(res, err, 'MEDIA_AUDIO_FAILED', '音频生成失败');
  }
});

module.exports = router;
