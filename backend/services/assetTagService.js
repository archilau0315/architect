/**
 * E-01 风格标签与案例标注
 * - 可标注资产：knowledge_asset（知识库图片）、project_media（项目素材）
 * - 标签组：style / space / material / scene；标签来源默认人工
 * - 标注/删除/查询/按标签检索资产
 */
const db = require('../db');

const TAG_GROUPS = ['style', 'space', 'material', 'scene'];

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function mapTag(row) {
  return {
    id: Number(row.id),
    projectId: row.project_id ? Number(row.project_id) : null,
    assetType: row.asset_type,
    assetId: Number(row.asset_id),
    tagGroup: row.tag_group,
    tag: row.tag,
    source: row.source,
    license: row.license || null,
    note: row.note || null,
    createdAt: row.created_at
  };
}

async function resolveAsset(userId, assetType, assetId) {
  if (assetType === 'knowledge_asset') {
    const [rows] = await db.query(
      `SELECT a.id, a.name, a.mime, s.project_id
         FROM kbit_knowledge_assets a JOIN kbit_knowledge_sources s ON s.id = a.source_id
        WHERE a.id = ? AND a.user_id = ? LIMIT 1`,
      [assetId, userId]
    );
    if (!rows[0]) throw bad('ASSET_NOT_FOUND', '素材不存在或无权访问');
    return { assetType, assetId: Number(assetId), name: rows[0].name, mime: rows[0].mime, projectId: rows[0].project_id ? Number(rows[0].project_id) : null, url: `/api/knowledge/assets/${assetId}/file` };
  }
  if (assetType === 'project_media') {
    const [rows] = await db.query('SELECT id, project_id, url, provider FROM kbit_project_media WHERE id = ? AND user_id = ? LIMIT 1', [assetId, userId]);
    if (!rows[0]) throw bad('ASSET_NOT_FOUND', '素材不存在或无权访问');
    return { assetType, assetId: Number(assetId), name: `素材 #${assetId}`, mime: null, projectId: rows[0].project_id ? Number(rows[0].project_id) : null, url: rows[0].url, provider: rows[0].provider || null };
  }
  throw bad('VALIDATION_FAILED', '不支持的素材类型');
}

async function listTaggingAssets(userId, projectId = null) {
  const mediaParams = [userId];
  let mediaSql = 'SELECT id, project_id, url, provider, created_at FROM kbit_project_media WHERE user_id = ?';
  if (projectId) { mediaSql += ' AND project_id = ?'; mediaParams.push(projectId); }
  mediaSql += ' ORDER BY id DESC LIMIT 60';
  const [media] = await db.query(mediaSql, mediaParams);

  const assetParams = [userId];
  let assetSql = `SELECT a.id, a.name, a.mime, s.project_id
                    FROM kbit_knowledge_assets a JOIN kbit_knowledge_sources s ON s.id = a.source_id
                   WHERE a.user_id = ?`;
  if (projectId) { assetSql += ' AND s.project_id = ?'; assetParams.push(projectId); }
  assetSql += ' ORDER BY a.id DESC LIMIT 60';
  const [assets] = await db.query(assetSql, assetParams);

  const items = [
    ...media.map((row) => ({ assetType: 'project_media', assetId: Number(row.id), name: `项目素材 #${row.id}`, projectId: row.project_id ? Number(row.project_id) : null, url: row.url, provider: row.provider || null, mime: null })),
    ...assets.map((row) => ({ assetType: 'knowledge_asset', assetId: Number(row.id), name: row.name, projectId: row.project_id ? Number(row.project_id) : null, url: `/api/knowledge/assets/${row.id}/file`, provider: null, mime: row.mime }))
  ];
  return items.sort((a, b) => b.assetId - a.assetId).slice(0, 80);
}

async function addTag(userId, { assetType, assetId, tagGroup, tag, note = '', license = '' } = {}) {
  const group = String(tagGroup || '').trim();
  const label = String(tag || '').trim().slice(0, 100);
  if (!TAG_GROUPS.includes(group)) throw bad('VALIDATION_FAILED', '标签组只能是 style / space / material / scene');
  if (!label) throw bad('VALIDATION_FAILED', '标签内容不能为空');
  const asset = await resolveAsset(userId, String(assetType), Number(assetId));
  await db.query(
    `INSERT INTO kbit_asset_tags (user_id, project_id, asset_type, asset_id, tag_group, tag, source, license, note)
     VALUES (?, ?, ?, ?, ?, ?, 'human', ?, ?)
     ON DUPLICATE KEY UPDATE license = VALUES(license), note = VALUES(note), source = 'human'`,
    [userId, asset.projectId, asset.assetType, asset.assetId, group, label, String(license || '').slice(0, 200), String(note || '').slice(0, 500)]
  );
  const [rows] = await db.query(
    'SELECT * FROM kbit_asset_tags WHERE user_id = ? AND asset_type = ? AND asset_id = ? AND tag_group = ? AND tag = ? LIMIT 1',
    [userId, asset.assetType, asset.assetId, group, label]
  );
  return mapTag(rows[0]);
}

async function removeTag(userId, tagId) {
  const [result] = await db.query('DELETE FROM kbit_asset_tags WHERE id = ? AND user_id = ?', [tagId, userId]);
  if (result.affectedRows === 0) throw bad('TAG_NOT_FOUND', '标签不存在或无权访问');
  return { ok: true, id: Number(tagId) };
}

async function listTags(userId, assetType, assetId) {
  const [rows] = await db.query('SELECT * FROM kbit_asset_tags WHERE user_id = ? AND asset_type = ? AND asset_id = ? ORDER BY tag_group, tag', [userId, assetType, Number(assetId)]);
  return rows.map(mapTag);
}

async function searchByTags(userId, { tagGroup = null, tag = null, projectId = null } = {}) {
  const params = [userId];
  let sql = 'SELECT * FROM kbit_asset_tags WHERE user_id = ?';
  if (projectId) { sql += ' AND project_id = ?'; params.push(projectId); }
  if (tagGroup) {
    if (!TAG_GROUPS.includes(tagGroup)) throw bad('VALIDATION_FAILED', '标签组不合法');
    sql += ' AND tag_group = ?'; params.push(tagGroup);
  }
  if (tag) { sql += ' AND tag = ?'; params.push(String(tag).slice(0, 100)); }
  sql += ' ORDER BY id DESC LIMIT 300';
  const [rows] = await db.query(sql, params);

  const groups = new Map();
  for (const row of rows) {
    const key = `${row.asset_type}:${row.asset_id}`;
    if (!groups.has(key)) groups.set(key, { assetType: row.asset_type, assetId: Number(row.asset_id), tags: [] });
    groups.get(key).tags.push(mapTag(row));
  }
  const results = [];
  for (const group of groups.values()) {
    try {
      const asset = await resolveAsset(userId, group.assetType, group.assetId);
      results.push({ asset, tags: group.tags });
    } catch { /* 资产已删除时跳过 */ }
  }
  return results;
}

module.exports = { TAG_GROUPS, resolveAsset, listTaggingAssets, addTag, removeTag, listTags, searchByTags };
