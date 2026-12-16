/**
 * 视频生成：Agnes 试用通道（text / keyframe），轮询直到完成并落盘
 * 统一记录到任务队列（type=media, model=video）
 */
const crypto = require('crypto');
const db = require('../db');
const agnesService = require('./agnesService');
const { saveBuffer } = require('./studioAssets');
const { buildCameraPrompt } = require('./storyboardService');
const egress = require('./egressGateway');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function logJob(userId, status, extra = {}) {
  try {
    if (status === 'start') {
      const jobId = crypto.randomUUID();
      await db.query(
        "INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, created_at, started_at) VALUES (?, ?, 'media', 'media', 'video', 'running', 10, ?, NOW(), NOW())",
        [jobId, userId, JSON.stringify(extra).slice(0, 4000)]
      );
      return jobId;
    }
    if (status === 'ok') {
      await db.query("UPDATE kbit_jobs SET status = 'succeeded', progress = 100, output_json = ?, finished_at = NOW() WHERE job_id = ?", [JSON.stringify(extra).slice(0, 4000), extra.jobId]);
    } else if (status === 'fail') {
      await db.query("UPDATE kbit_jobs SET status = 'failed', progress = 100, error_message = ?, finished_at = NOW() WHERE job_id = ?", [String(extra.error || '视频生成失败').slice(0, 500), extra.jobId]);
    }
  } catch {
    /* 日志失败忽略 */
  }
}

async function generateVideo(userId, { operation = 'text-to-video', prompt = '', referenceUrl = '', seconds = 4, aspectRatio = '16:9', camera = 'street', projectId = null } = {}) {
  const mode = referenceUrl ? 'keyframe' : 'text';
  const finalPrompt = buildCameraPrompt(camera, [prompt, '建筑方案视频，真实材质与自然光'].filter(Boolean).join('。'));
  const jobId = await logJob(userId, 'start', { operation, prompt: finalPrompt, referenceUrl, seconds, aspectRatio, projectId });
  let callId = null;

  try {
    if (process.env.AGNES_ENABLED !== 'true') {
      throw Object.assign(new Error('Agnes 视频通道未启用'), { code: 'VIDEO_UNAVAILABLE' });
    }
    const videoModel = process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash';
    const scopeSummary = {
      operation,
      promptChars: finalPrompt.length,
      promptHash: crypto.createHash('sha256').update(finalPrompt).digest('hex').slice(0, 16),
      seconds: Number(seconds) || 4,
      reference: Boolean(referenceUrl),
      camera,
      aspectRatio
    };
    const gate = await egress.assertEgress(userId, { projectId, purpose: 'video', provider: 'agnes', model: videoModel, scopeSummary });
    callId = await egress.startModelCall(userId, { projectId, purpose: 'video', provider: 'agnes', model: videoModel, consentId: gate.consentId, inputSummary: scopeSummary });
    const maxRetries = Number(process.env.VIDEO_QUEUE_RETRIES || 3);
    let created = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        created = await agnesService.createVideo({
          model: process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash',
          prompt: finalPrompt,
          seconds: Number(seconds) || 4,
          mode,
          aspectRatio,
          firstFrame: referenceUrl || undefined
        });
        break;
      } catch (err) {
        const retryable = err.code === 'AGNES_VIDEO_QUEUE_FULL' || err.code === 'AGNES_RATE_LIMITED' || /排队|429|rate/i.test(String(err.message || ''));
        if (!retryable || attempt >= maxRetries) throw err;
        const waitMs = Number(process.env.VIDEO_QUEUE_RETRY_MS || 20000) * (attempt + 1);
        try {
          await db.query('UPDATE kbit_jobs SET progress = ? WHERE job_id = ?', [Math.min(90, 15 + attempt * 10), jobId]);
        } catch {
          /* ignore */
        }
        await sleep(waitMs);
      }
    }
    if (!created) throw Object.assign(new Error('视频任务提交失败'), { code: 'VIDEO_FAILED' });

    const deadline = Date.now() + Number(process.env.VIDEO_TIMEOUT_MS || 180000);
    let status = null;
    let lastProgress = 10;
    while (Date.now() < deadline) {
      await sleep(5000);
      try {
        status = await agnesService.getVideoStatus(created.videoId, process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash');
      } catch (err) {
        await logJob(userId, 'fail', { jobId, error: err.message });
        throw err;
      }
      const progress = Math.min(95, 20 + Math.round((status.progress || 0) * 0.7));
      if (progress !== lastProgress) {
        lastProgress = progress;
        try {
          await db.query('UPDATE kbit_jobs SET progress = ? WHERE job_id = ?', [progress, jobId]);
        } catch { /* ignore */ }
      }
      if (status.error) {
        await logJob(userId, 'fail', { jobId, error: String(status.error) });
        throw new Error(`视频生成失败：${status.error}`);
      }
      if (status.url) break;
      if (['failed', 'error', 'cancelled'].includes(String(status.status).toLowerCase())) {
        await logJob(userId, 'fail', { jobId, error: `状态 ${status.status}` });
        throw new Error(`视频生成失败：${status.status}`);
      }
    }
    if (!status || !status.url) {
      await logJob(userId, 'fail', { jobId, error: '视频生成超时' });
      throw new Error('视频生成超时，任务可能仍在上游处理');
    }

    let url = status.url;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
      const buffer = Buffer.from(await res.arrayBuffer());
      if (res.ok && buffer.length > 1000) {
        url = saveBuffer(buffer, `video-${jobId.slice(0, 8)}.mp4`);
      }
    } catch {
      /* 下载失败则保留远端地址 */
    }

    try {
      if (projectId) {
        await db.query(
          'INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider, reference_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [userId, projectId, url, 'video', finalPrompt.slice(0, 2000), 'agnes', referenceUrl || null]
        );
      }
    } catch { /* 入库失败不影响返回 */ }

    await egress.finishModelCall(callId, { status: 'succeeded', outputRef: { video: true } });
    await logJob(userId, 'ok', { jobId, video: url, provider: 'agnes' });
    return { url, provider: 'agnes', model: process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash', seconds: Number(seconds) || 4, prompt: finalPrompt };
  } catch (err) {
    if (callId) {
      await egress.finishModelCall(callId, { status: 'failed', errorCode: err.code || 'VIDEO_FAILED', errorMessage: err.message });
    }
    if (!String(err.message || '').includes('视频生成失败') && err.code !== 'VIDEO_UNAVAILABLE') {
      await logJob(userId, 'fail', { jobId, error: err.message });
    }
    throw Object.assign(new Error(err.message || '视频生成失败'), { code: err.code || 'VIDEO_FAILED' });
  }
}

module.exports = { generateVideo };
