/**
 * 总平上色 + 总平转鸟瞰：以项目现状图为参考，走媒体服务生成并入库
 */
const media = require('./mediaService');
const { tagAndBackfill } = require('./visualMediaService');

async function buildMediaPlan({ userId, project, params = {} } = {}) {
  const planUrl = project?.master_plan_url;
  const lines = ['## 总平上色与鸟瞰', ''];
  if (!planUrl) {
    lines.push('项目尚未上传现状图/总平线稿。请先在项目页上传图片版总平（jpg/png/webp），再重新运行本任务。');
    return lines.join('\n');
  }
  if (/\.pdf/i.test(String(planUrl)) || String(project?.master_plan_mime || '').includes('pdf')) {
    lines.push('当前总平为 PDF，暂不能作为参考图。请上传图片版总平后再运行。');
    return lines.join('\n');
  }

  const targets = [
    { operation: 'masterplan-color', label: '总平上色', prompt: '按总平面线稿上色：道路、绿地、铺装、水面、建筑屋顶分区明确，保持原有轮廓与比例。' },
    { operation: 'masterplan-birdseye', label: '总平转鸟瞰', prompt: '把总平面图转为鸟瞰效果图：保持建筑位置、道路与红线范围，增加体量高度、光影与周边环境。' }
  ];

  const generated = [];
  for (const target of targets) {
    try {
      const result = await media.generate(userId, {
        operation: target.operation,
        prompt: target.prompt,
        referenceUrl: planUrl,
        size: '512x384',
        n: 1,
        projectId: project?.id || null
      });
      generated.push({ urls: result.urls || [], provider: result.provider });
      lines.push(`- **${target.label}**（${result.provider}）：${result.urls.join('、')}`);
    } catch (err) {
      lines.push(`- **${target.label}**：生成失败（${err.message}）`);
    }
  }

  for (const g of generated) { await tagAndBackfill(userId, project.id, g.urls, g.provider); }
  lines.push('', `> 已写入项目素材库；${params.floors || 2} 层方案可继续在画布中精修。`, '> 免费通道约 45 秒 1 张，建议至少间隔 45 秒；如需批量出图请配置图像 Key。');
  return lines.join('\n');
}

module.exports = { buildMediaPlan };
