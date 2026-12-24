/**
 * airun · 视频执行器（video）
 * 上游给的是临时链接，必须下载落盘成自己的地址再返回
 */
const adapters = require('../../../providers');
const { fetchBinary } = require('../../../providers/http');
const { saveBuffer } = require('../../studioAssets');
const { updateJob } = require('../lifecycle');
const { emit } = require('../progress');

async function run(job, input, provider, apiKey) {
  const result = await adapters.video(provider, apiKey, {
    model: job.model,
    prompt: input.prompt,
    imageUrl: input.imageUrl,
    aspectRatio: input.aspectRatio || '16:9',
    durationSeconds: input.durationSeconds || 4,
    onProgress: (percent) => {
      const value = Math.max(10, Math.min(95, Math.round(percent)));
      updateJob(job.job_id, { progress: value }).catch(() => {});
      emit(job.job_id, 'progress', { jobId: job.job_id, status: 'running', progress: value });
    }
  });

  const videos = [];
  for (const item of result.videos) {
    const buffer = await fetchBinary(item.url, { headers: item.headers });
    videos.push({ url: saveBuffer(buffer, `${job.job_id}.mp4`, job.user_id) });
  }
  if (videos.length === 0) {
    throw Object.assign(new Error('上游没有返回视频文件'), { code: 'EMPTY_OUTPUT' });
  }
  return { output: { videos }, usage: result.usage || null };
}

module.exports = { run };
