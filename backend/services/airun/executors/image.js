/**
 * airun · 图像执行器（image）
 * 蒙版先校验能力再调用；参数按模型能力收边；结构化输入才编译提示词
 */
const adapters = require('../../../providers');
const { fetchBinary } = require('../../../providers/http');
const promptCompiler = require('../../promptCompiler');
const capabilityMatrix = require('../../../providers/capability');
const { saveBase64 } = require('../../studioAssets');
const { shouldCompile } = require('../input');
const sizing = require('./sizing');

function isPrivateHost(hostname) {
  return ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'].includes(hostname)
    || /^10\./.test(hostname)
    || /^192\.168\./.test(hostname)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
}

/**
 * 本地/内网地址（例如本地后端 3001 的项目素材）厂商根本取不到，
 * 由服务端自己下载后内联成 data URI 再交给上游，避免"上游调用失败"这种无信息报错
 */
async function inlinePrivateUrl(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return url;
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    return url;
  }
  if (!isPrivateHost(hostname)) return url;

  const buffer = await fetchBinary(url);
  if (buffer.length > 8 * 1024 * 1024) {
    throw Object.assign(new Error('参考图超过 8MB，无法转交上游模型'), { code: 'IMAGE_TOO_LARGE' });
  }
  const ext = (url.split('?')[0].split('.').pop() || 'png').toLowerCase();
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

async function generate(job, input, provider, apiKey) {
  let compiled = null;
  let prompt = input.prompt;
  let imageUrl = input.imageUrl;

  // 蒙版必须先确认模型支持，不支持就明确拒绝，绝不"整图重生成再贴回"
  if (input.mask) {
    const maskCheck = capabilityMatrix.checkMask(provider.key, job.model);
    if (!maskCheck.supported) {
      throw Object.assign(new Error(maskCheck.reason), { code: 'MASK_UNSUPPORTED' });
    }
  }

  // 能力矩阵：把参数收进模型真实支持的范围，换模型不再报错或出废图
  const capability = capabilityMatrix.getCapability(provider.key, job.model);
  const limits = capabilityMatrix.clampImageRequest(provider.key, job.model, input);

  if (shouldCompile(input)) {
    compiled = promptCompiler.compile({
      prompt,
      note: input.note,
      brief: input.brief,
      skills: input.skills,
      style: input.style,
      references: input.references,
      controlStrength: input.controlStrength,
      protocol: provider.protocol,
      systemBase: input.agentSystem,
      inlineLimit: capability && capability.image ? capability.image.multiRef : undefined
    });
    prompt = compiled.prompt;
    if (!imageUrl) {
      const primary = compiled.referencePlan.find((item) => item.delivery === 'inline');
      if (primary) imageUrl = primary.url;
    }
  }

  // 内网/本地地址先内联，否则上游拉不到图
  imageUrl = await inlinePrivateUrl(imageUrl);

  // 没手选尺寸时按底图宽高比选一档：比例一致，轮廓才不会被模型重排
  const referenceUrl = imageUrl || (compiled && compiled.referencePlan[0] && compiled.referencePlan[0].url);
  const shape = await sizing.resolveImageShape(provider.key, job.model, {
    size: limits.patch.size != null ? limits.patch.size : input.size,
    aspectRatio: limits.patch.aspectRatio != null ? limits.patch.aspectRatio : input.aspectRatio,
    imageUrl: referenceUrl
  });

  const result = await adapters.image(provider, apiKey, {
    model: job.model,
    prompt,
    size: shape.size,
    n: limits.patch.n != null ? limits.patch.n : input.n,
    aspectRatio: shape.aspectRatio || (limits.patch.aspectRatio != null ? limits.patch.aspectRatio : input.aspectRatio),
    imageUrl,
    mask: input.mask
  });

  // 图片落盘成固定地址，避免 base64 撑大任务表与画布快照
  const adjustments = limits.adjustments;
  const images = [];
  for (let index = 0; index < result.images.length; index += 1) {
    const item = result.images[index];
    if (!item.b64) {
      images.push({ url: item.url || null });
      continue;
    }
    // 交付侧比例归一：上游回的尺寸常是近似值，这里裁到与底图/画幅完全一致
    const fitted = await sizing.fitBase64ToRatio(item.b64, shape.ratio);
    if (fitted.applied) {
      adjustments.push(`画面比例由 ${fitted.from} 校正为 ${fitted.to}`);
    } else if (fitted.skipped === 'TOO_FAR') {
      adjustments.push(`模型未按 ${shape.ratio ? shape.ratio.toFixed(3) : '目标'} 比例出图（实际 ${fitted.from}），未做裁切以免损失构图`);
    }
    images.push({ url: saveBase64(fitted.base64, `${job.job_id}-${index + 1}.png`, job.user_id) });
  }

  return {
    images,
    usage: result.usage || null,
    compile: compiled ? promptCompiler.toStorable(compiled) : null,
    designLanguage: input.designLanguage || null,
    referenceAssets: Array.isArray(input.referenceAssets) ? input.referenceAssets : null,
    adjustments,
    masked: Boolean(input.mask)
  };
}

async function run(job, input, provider, apiKey) {
  const result = await generate(job, input, provider, apiKey);
  const output = { images: result.images };
  // 编译结果随成果落库：这张图当时用了什么提示词、参考资产与控制强度，可回溯
  if (result.compile) output.compile = result.compile;
  if (result.adjustments && result.adjustments.length > 0) output.adjustments = result.adjustments;
  if (result.masked) output.masked = true;
  return { output, usage: result.usage || null };
}

module.exports = { generate, run };
