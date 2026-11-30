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

router.post('/jobs', async (req, res) => {
  try {
    const urls = normalizeUrls(req.body?.urls);
    const tier = await getUserTier(req);
    // 只有具备无水印权限的会员才能去掉水印，其余一律加水印
    const watermark = req.body?.watermark === false ? !isNoWatermarkTier(tier) : true;
    // 规格白名单 + 会员上限校验（free/basic 最高 720P）
    const spec = normalizeSpec(req.body?.spec, tier);
    const job = await createJob({ urls, watermark, ownerKey: buildOwnerKey(req), tier, spec });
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

module.exports = router;
