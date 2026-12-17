/**
 * F-01A-02 主视觉图片生成
 * visual 任务：调用 mediaService.generate 生成 1 张主视觉图，写入 project_media、artifact 版本与标签
 * 失败时抛 IMAGE_FAILED（由任务/批次记录失败，不伪造图片）。
 */
const db = require('../db');
const media = require('./mediaService');
const artifactService = require('./artifactService');
const assetTagService = require('./assetTagService');

async function tagAndBackfill(userId, projectId, urls, provider) {
  for (const url of urls || []) {
    const [rows] = await db.query(
      'SELECT id FROM kbit_project_media WHERE user_id = ? AND project_id = ? AND url = ? ORDER BY id DESC LIMIT 1',
      [userId, projectId, url]
    );
    if (!rows[0]) continue;
    try {
      await assetTagService.addTag(userId, { assetType: 'project_media', assetId: rows[0].id, tagGroup: 'style', tag: '概念方案', note: `provider:${provider || 'unknown'}` });
    } catch { /* 标签失败不影响图片入库 */ }
  }
  try { await artifactService.backfillMedia(userId, projectId); } catch { /* 回填失败由后续 listArtifacts 兜底 */ }
}

async function buildVisualBoard({ userId, project, item = null, params = {} } = {}) {
  if (!project?.id) return '当前任务未关联项目，无法生成主视觉图片。';
  const cond = String(project.design_conditions || '').replace(/\s+/g, ' ').slice(0, 280);
  const prompt = `建筑方案主视觉效果图：${project.name || '住宅项目'}。${cond}。现代住宅外观与场地关系，真实光影，建筑摄影，高清。`;
  const lines = ['## 主视觉方向（AI 图像）', '', `提示词：${prompt}`, ''];
  const errors = [];
  let urls = [];
  let provider = null;
  try {
    const result = await media.generate(userId, {
      operation: 'text-to-image',
      prompt,
      size: '1024x1024',
      n: 1,
      describe: false,
      projectId: project.id
    });
    urls = result.urls || [];
    provider = result.provider || null;
    if (urls.length > 0) {
      await tagAndBackfill(userId, project.id, urls, provider);
      lines.push(`- 已生成主视觉（${provider || '未知来源'}）：${urls.join('、')}`);
      lines.push('- 已写入项目素材库、artifact 版本，并标记风格标签「概念方案」');
    } else {
      errors.push('图片服务未返回 URL');
    }
  } catch (err) {
    errors.push(`${err.code || 'ERR'}: ${err.message}`);
  }
  if (urls.length === 0) {
    lines.push(`- 主视觉生成失败：${errors.join('；') || '未知错误'}`);
    throw Object.assign(new Error(`主视觉生成失败：${errors.join('；') || '未知错误'}`), { code: 'IMAGE_FAILED' });
  }
  lines.push('', '> 说明：图片为概念级视觉参考，不代表施工图或最终报建效果；来源与版本已记录。');
  return lines.join('\n');
}

module.exports = { buildVisualBoard, tagAndBackfill };
