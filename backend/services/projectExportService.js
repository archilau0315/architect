/**
 * 整套交付打包：交付物 + 效果图 + 图纸 + 预算 CSV + 清单
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { STUDIO_DIR } = require('./studioAssets');
const { createZip } = require('./zipService');

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

async function buildProjectZip(userId, projectId) {
  const [projects] = await db.query('SELECT id, name, root_path, updated_at FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
  if (!projects[0]) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND' });
  const project = projects[0];
  const entries = [];
  const manifest = { project: project.name, exportedAt: new Date().toISOString(), items: [] };

  const [media] = await db.query('SELECT url, operation, prompt FROM kbit_project_media WHERE user_id = ? AND project_id = ? ORDER BY id ASC', [userId, projectId]);
  media.forEach((item) => {
    const name = path.basename(String(item.url).split('?')[0]);
    const data = readIfExists(path.join(STUDIO_DIR, name));
    if (data) {
      entries.push({ name: `images/${name}`, data });
      manifest.items.push({ type: 'image', file: `images/${name}`, operation: item.operation });
    }
  });

  ['floor1', 'floor2', 'section', 'elevation'].forEach((key) => {
    const name = `drawing-${projectId}-${key}.svg`;
    const data = readIfExists(path.join(STUDIO_DIR, name));
    if (data) {
      entries.push({ name: `drawings/${name}`, data });
      manifest.items.push({ type: 'drawing', file: `drawings/${name}` });
    }
  });

  const [deliverables] = await db.query(
    `SELECT d.id, d.item_id, d.title, d.type, d.file_url, d.version
       FROM kbit_deliverables d JOIN kbit_briefs b ON b.id = d.brief_id
      WHERE b.project_id = ? AND d.user_id = ? ORDER BY d.version ASC`,
    [projectId, userId]
  );
  const latest = new Map();
  deliverables.forEach((row) => latest.set(row.item_id, row));
  latest.forEach((row) => {
    const name = path.basename(String(row.file_url || '').split('?')[0]);
    const data = readIfExists(path.join(STUDIO_DIR, name));
    if (data) {
      entries.push({ name: `deliverables/${name}`, data });
      manifest.items.push({ type: 'deliverable', file: `deliverables/${name}`, title: row.title, version: row.version });
    }
  });

  try {
    fs.readdirSync(STUDIO_DIR)
      .filter((name) => name.startsWith(`budget-${projectId}-`) && name.endsWith('.csv'))
      .forEach((name) => {
        entries.push({ name: `budget/${name}`, data: fs.readFileSync(path.join(STUDIO_DIR, name)) });
        manifest.items.push({ type: 'budget', file: `budget/${name}` });
      });
  } catch {
    /* 没有预算文件 */
  }

  entries.unshift({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  return { buffer: createZip(entries), count: entries.length, manifest };
}

module.exports = { buildProjectZip };
