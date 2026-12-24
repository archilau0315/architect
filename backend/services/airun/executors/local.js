/**
 * airun · 本地执行器
 * ppt / html / video_merge / knowledge_import 全在本机完成，不走厂商与密钥
 */
const { buildPptx, buildHtmlFile, buildDeck } = require('../../studioExport');
const { mergeClips } = require('../../videoConcat');
const knowledgeImport = require('../../knowledgeImportService');
const { updateJob } = require('../lifecycle');
const { emit } = require('../progress');

async function runPpt(job, input) {
  // E5：给了 deck 就出方案册（封面→条件→对比→方向→指标→溯源），老 slides 走原逻辑
  if (input.deck && typeof input.deck === 'object') {
    const deck = await buildDeck({
      deck: { ...input.deck, title: input.deck.title || input.title },
      userId: job.user_id,
      filename: `${job.job_id}.pptx`,
      htmlFilename: `${job.job_id}.html`
    });
    return {
      files: [
        { url: deck.url, kind: 'pptx' },
        { url: deck.htmlUrl, kind: 'html' }
      ],
      slideCount: deck.slideCount,
      deck: {
        templateKey: deck.templateKey,
        templateName: deck.templateName,
        bodyPages: deck.bodyPages,
        tracePages: deck.tracePages,
        pageCount: deck.pageCount,
        note: deck.note
      }
    };
  }

  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    throw Object.assign(new Error('缺少幻灯片大纲'), { code: 'SLIDES_REQUIRED' });
  }
  const result = await buildPptx({
    title: input.title,
    slides: input.slides,
    filename: `${job.job_id}.pptx`
  });
  return { files: [{ url: result.url, kind: 'pptx' }], slideCount: result.slideCount };
}

async function runHtml(job, input) {
  const result = buildHtmlFile({
    title: input.title,
    html: input.content || input.html,
    filename: `${job.job_id}.html`
  });
  return { files: [{ url: result.url, kind: 'html' }] };
}

/** 视频合并：把流程里多段成片按顺序拼成一条（本地 FFmpeg，不走厂商） */
async function runVideoMerge(job, input) {
  const result = await mergeClips({
    clips: Array.isArray(input.clips) ? input.clips : [],
    filename: `${job.job_id}.mp4`,
    onProgress: (ratio) => {
      const value = Math.max(10, Math.min(95, Math.round(ratio * 100)));
      updateJob(job.job_id, { progress: value }).catch(() => {});
      emit(job.job_id, 'progress', { jobId: job.job_id, status: 'running', progress: value });
    }
  });
  return {
    videos: [{ url: result.url }],
    files: [{ url: result.url, kind: 'mp4' }],
    seconds: result.seconds,
    segments: result.segments
  };
}

/** 目录导入知识库：进度按"已处理 / 待处理"折算成 10~95 */
async function runKnowledgeImport(job, input) {
  const jobId = job.job_id;
  const rootPath = String(input.path || '').trim();
  if (!rootPath) throw Object.assign(new Error('缺少目录路径'), { code: 'PATH_REQUIRED' });

  emit(jobId, 'progress', { jobId, status: 'running', progress: 5 });
  await updateJob(jobId, { progress: 5 });

  return knowledgeImport.runImport({
    userId: job.user_id,
    projectId: input.projectId || null,
    root: rootPath,
    limit: Number(input.limit) || 300,
    onProgress: (progress) => {
      const percent = Math.min(95, 10 + Math.round((progress.processed / Math.max(1, progress.processed + progress.remaining)) * 85));
      updateJob(jobId, { progress: percent }).catch(() => {});
      emit(jobId, 'progress', { jobId, status: 'running', progress: percent, detail: progress });
    }
  });
}

async function runLocal(job, input) {
  if (job.type === 'ppt') return runPpt(job, input);
  if (job.type === 'html') return runHtml(job, input);
  return runVideoMerge(job, input);
}

module.exports = { runPpt, runHtml, runVideoMerge, runKnowledgeImport, runLocal };
