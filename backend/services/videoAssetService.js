const db = require('../db');
const {
  toJsonText, parseJson, clampInt, normalizeText, normalizeOptionalText,
  normalizeAssetType, isSafeStorageRef
} = require('./videoWorkbenchUtils');
const { assertProjectOwner } = require('./videoProjectService');

/**
 * 可复用资产服务（P1-B）
 * 只存存储引用，不存 Base64；删除走软删除，保证历史任务仍可追踪。
 */

const ASSET_FIELDS = `id, user_id, project_id, asset_type, name, storage_ref, mime_type,
  size_bytes, meta_json, source, deleted_at, created_at, updated_at`;

const serialize = (row) => {
  if (!row) return null;
  return {
    assetId: Number(row.id),
    userId: row.user_id,
    projectId: row.project_id == null ? null : Number(row.project_id),
    assetType: row.asset_type,
    name: row.name,
    storageRef: row.storage_ref,
    mimeType: row.mime_type || '',
    sizeBytes: row.size_bytes == null ? null : Number(row.size_bytes),
    meta: parseJson(row.meta_json),
    source: row.source || '',
    deletedAt: row.deleted_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

const assertSceneOwner = async (sceneId, userId) => {
  const id = clampInt(sceneId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;
  const [rows] = await db.query(
    'SELECT id FROM kbit_video_scenes WHERE id = ? AND user_id = ? LIMIT 1',
    [id, String(userId)]
  );
  return rows[0] ? id : null;
};

const assertAssetOwner = async (assetId, userId) => {
  const id = clampInt(assetId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;
  const [rows] = await db.query(
    'SELECT id FROM kbit_video_assets WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
    [id, String(userId)]
  );
  return rows[0] ? id : null;
};

async function createAsset({ userId, projectId = null, assetType, name, storageRef, mimeType, sizeBytes, meta, source } = {}) {
  const safeName = normalizeText(name, 200);
  if (!safeName) return { error: 'NAME_REQUIRED' };
  if (!isSafeStorageRef(storageRef)) return { error: 'INVALID_STORAGE_REF' };

  let safeProjectId = null;
  if (projectId != null && projectId !== '') {
    safeProjectId = await assertProjectOwner(projectId, userId);
    if (!safeProjectId) return { error: 'PROJECT_NOT_FOUND' };
  }

  const [result] = await db.query(
    `INSERT INTO kbit_video_assets
      (user_id, project_id, asset_type, name, storage_ref, mime_type, size_bytes, meta_json, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(userId),
      safeProjectId,
      normalizeAssetType(assetType),
      safeName,
      String(storageRef).trim(),
      normalizeOptionalText(mimeType, 100),
      sizeBytes == null ? null : clampInt(sizeBytes, 0, Number.MAX_SAFE_INTEGER, null),
      toJsonText(meta),
      normalizeOptionalText(source, 100)
    ]
  );
  const [rows] = await db.query(`SELECT ${ASSET_FIELDS} FROM kbit_video_assets WHERE id = ? LIMIT 1`, [result.insertId]);
  return { asset: serialize(rows[0]) };
}

async function listAssets(userId, { projectId = null, assetType = null, limit = 50, offset = 0 } = {}) {
  if (userId == null || userId === '') return [];
  const safeLimit = clampInt(limit, 1, 200, 50);
  const safeOffset = clampInt(offset, 0, Number.MAX_SAFE_INTEGER, 0);
  const params = [String(userId)];
  let sql = `SELECT ${ASSET_FIELDS} FROM kbit_video_assets WHERE user_id = ? AND deleted_at IS NULL`;
  if (projectId != null && projectId !== '') {
    sql += ' AND (project_id = ? OR project_id IS NULL)';
    params.push(clampInt(projectId, 0, Number.MAX_SAFE_INTEGER, 0));
  }
  if (assetType) {
    sql += ' AND asset_type = ?';
    params.push(normalizeAssetType(assetType));
  }
  sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(safeLimit, safeOffset);
  const [rows] = await db.query(sql, params);
  return rows.map(serialize);
}

async function updateAsset(assetId, userId, patch = {}) {
  const id = await assertAssetOwner(assetId, userId);
  if (!id) return null;

  const sets = [];
  const params = [];
  const push = (column, value) => {
    if (value === undefined) return;
    sets.push(`${column} = ?`);
    params.push(value);
  };

  if (patch.name !== undefined) {
    const safeName = normalizeText(patch.name, 200);
    if (!safeName) return { error: 'NAME_REQUIRED' };
    push('name', safeName);
  }
  if (patch.assetType !== undefined) push('asset_type', normalizeAssetType(patch.assetType));
  if (patch.storageRef !== undefined) {
    if (!isSafeStorageRef(patch.storageRef)) return { error: 'INVALID_STORAGE_REF' };
    push('storage_ref', String(patch.storageRef).trim());
  }
  if (patch.mimeType !== undefined) push('mime_type', normalizeOptionalText(patch.mimeType, 100));
  if (patch.sizeBytes !== undefined) push('size_bytes', patch.sizeBytes == null ? null : clampInt(patch.sizeBytes, 0, Number.MAX_SAFE_INTEGER, null));
  if (patch.meta !== undefined) push('meta_json', toJsonText(patch.meta));
  if (patch.source !== undefined) push('source', normalizeOptionalText(patch.source, 100));
  if (patch.projectId !== undefined) {
    if (patch.projectId == null || patch.projectId === '') {
      push('project_id', null);
    } else {
      const owned = await assertProjectOwner(patch.projectId, userId);
      if (!owned) return { error: 'PROJECT_NOT_FOUND' };
      push('project_id', owned);
    }
  }

  if (sets.length > 0) {
    params.push(id, String(userId));
    await db.query(`UPDATE kbit_video_assets SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params);
  }
  const [rows] = await db.query(`SELECT ${ASSET_FIELDS} FROM kbit_video_assets WHERE id = ? LIMIT 1`, [id]);
  return { asset: serialize(rows[0]) };
}

async function softDeleteAsset(assetId, userId) {
  const id = await assertAssetOwner(assetId, userId);
  if (!id) return false;
  const [result] = await db.query(
    'UPDATE kbit_video_assets SET deleted_at = NOW() WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [id, String(userId)]
  );
  return result.affectedRows > 0;
}

async function linkAsset({ userId, sceneId, assetId, role = 'reference' } = {}) {
  const safeScene = await assertSceneOwner(sceneId, userId);
  if (!safeScene) return { error: 'SCENE_NOT_FOUND' };
  const safeAsset = await assertAssetOwner(assetId, userId);
  if (!safeAsset) return { error: 'ASSET_NOT_FOUND' };

  const safeRole = normalizeOptionalText(role, 50) || 'reference';
  await db.query(
    `INSERT IGNORE INTO kbit_video_scene_assets (scene_id, asset_id, user_id, role)
     VALUES (?, ?, ?, ?)`,
    [safeScene, safeAsset, String(userId), safeRole]
  );
  return { link: { sceneId: safeScene, assetId: safeAsset, role: safeRole } };
}

async function unlinkAsset({ userId, sceneId, assetId, role = null } = {}) {
  const safeScene = clampInt(sceneId, 1, Number.MAX_SAFE_INTEGER, 0);
  const safeAsset = clampInt(assetId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!safeScene || !safeAsset) return false;

  const params = [safeScene, safeAsset, String(userId)];
  let sql = 'DELETE FROM kbit_video_scene_assets WHERE scene_id = ? AND asset_id = ? AND user_id = ?';
  if (role) {
    sql += ' AND role = ?';
    params.push(normalizeOptionalText(role, 50) || 'reference');
  }
  const [result] = await db.query(sql, params);
  return result.affectedRows > 0;
}

async function listSceneAssets(userId, sceneId) {
  const safeScene = await assertSceneOwner(sceneId, userId);
  if (!safeScene) return [];
  const [rows] = await db.query(
    `SELECT sa.role, a.id, a.user_id, a.project_id, a.asset_type, a.name, a.storage_ref, a.mime_type,
            a.size_bytes, a.meta_json, a.source, a.deleted_at, a.created_at, a.updated_at
     FROM kbit_video_scene_assets sa
     JOIN kbit_video_assets a ON a.id = sa.asset_id
     WHERE sa.scene_id = ? AND sa.user_id = ?
     ORDER BY sa.id ASC`,
    [safeScene, String(userId)]
  );
  return rows.map((row) => ({ ...serialize(row), role: row.role }));
}

module.exports = {
  serialize,
  createAsset,
  listAssets,
  updateAsset,
  softDeleteAsset,
  linkAsset,
  unlinkAsset,
  listSceneAssets
};
