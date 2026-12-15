/**
 * 参考图搜集：从知识库图片资产中收集参考图，复制到项目素材库
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { STUDIO_DIR, saveBuffer, publicUrl } = require('./studioAssets');

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

async function collectReferences({ userId, project, limit = 6 } = {}) {
  const projectId = project?.id || null;
  const [rows] = await db.query(
    `SELECT a.id, a.path, a.name, a.caption, a.mime, s.name AS source_name
       FROM kbit_knowledge_assets a
       LEFT JOIN kbit_knowledge_sources s ON s.id = a.source_id
      WHERE a.user_id = ? AND (? IS NULL OR s.project_id = ? OR s.project_id IS NULL)
      ORDER BY a.id DESC LIMIT ?`,
    [userId, projectId, projectId, limit + 4]
  );

  const lines = ['## 参考图搜集', ''];
  if (rows.length === 0) {
    lines.push('知识库暂无参考图。建议先导入带图片的案例目录，或上传参考图到资料库后再运行。');
    return lines.join('\n');
  }

  const saved = [];
  for (const row of rows) {
    if (saved.length >= limit) break;
    const ext = path.extname(String(row.path || '')).toLowerCase();
    if (!IMAGE_EXT.has(ext)) continue;
    try {
      if (!fs.existsSync(row.path)) continue;
      const caption = String(row.caption || row.name || '').slice(0, 200);
      if (projectId) {
        const [dup] = await db.query(
          "SELECT id, url FROM kbit_project_media WHERE user_id = ? AND project_id = ? AND operation = 'reference' AND prompt = ? LIMIT 1",
          [userId, projectId, caption]
        );
        if (dup[0]) {
          saved.push({ url: dup[0].url, name: caption || row.name, source: row.source_name || '资料库' });
          continue;
        }
      }
      const buffer = fs.readFileSync(row.path);
      const name = `reference-${projectId || 'project'}-${Date.now()}-${saved.length + 1}${ext}`;
      saveBuffer(buffer, name);
      const url = publicUrl(name);
      if (projectId) {
        await db.query(
          'INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, ?, ?, ?, ?)',
          [userId, projectId, url, 'reference', caption, 'library']
        );
      }
      saved.push({ url, name: caption || row.name, source: row.source_name || '资料库' });
    } catch {
      /* 单张失败跳过 */
    }
  }

  if (saved.length === 0) {
    lines.push('资料库中有图片记录，但文件不可读或不是图片；请重新导入案例目录。');
    return lines.join('\n');
  }

  lines.push(`已搜集 ${saved.length} 张参考图并存入项目素材库：`, '');
  saved.forEach((item, index) => {
    lines.push(`${index + 1}. **${item.name}**（${item.source}）— ${item.url}`);
  });
  lines.push('', '> 参考图来自工作室资料库，仅作方案参考；引用时请核对来源与版权。');
  return lines.join('\n');
}

module.exports = { collectReferences };
