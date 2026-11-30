const db = require('../db');
const { toJsonText, parseJson, clampInt, normalizeText, normalizeOptionalText } = require('./videoWorkbenchUtils');
const { assertProjectOwner } = require('./videoProjectService');

/**
 * 视频分镜服务（P1-B）
 * 分镜挂在项目下，所有读写同时校验 project_id 与 user_id。
 */

const SCENE_FIELDS = `id, project_id, user_id, order_index, title, shot_note, prompt, model,
  params_json, estimated_cost, actual_cost, status, review_status, version, task_id, cover_url,
  canvas_x, canvas_y, created_at, updated_at`;

const SCENE_STATUS = ['draft', 'ready', 'queued', 'generating', 'succeeded', 'failed', 'cancelled'];
const REVIEW_STATUS = ['pending', 'approved', 'rejected'];

const serialize = (row) => {
  if (!row) return null;
  return {
    sceneId: Number(row.id),
    projectId: Number(row.project_id),
    userId: row.user_id,
    orderIndex: Number(row.order_index) || 0,
    title: row.title || '',
    shotNote: row.shot_note || '',
    prompt: row.prompt || '',
    model: row.model || '',
    params: parseJson(row.params_json),
    estimatedCost: Number(row.estimated_cost) || 0,
    actualCost: Number(row.actual_cost) || 0,
    status: row.status,
    reviewStatus: row.review_status,
    version: Number(row.version) || 1,
    taskId: row.task_id || null,
    coverUrl: row.cover_url || '',
    canvasX: row.canvas_x === null || row.canvas_x === undefined ? null : Number(row.canvas_x),
    canvasY: row.canvas_y === null || row.canvas_y === undefined ? null : Number(row.canvas_y),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

async function getScene(sceneId, userId) {
  const id = clampInt(sceneId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;
  const [rows] = await db.query(
    `SELECT ${SCENE_FIELDS} FROM kbit_video_scenes WHERE id = ? AND user_id = ? LIMIT 1`,
    [id, String(userId)]
  );
  return serialize(rows[0]);
}

async function createScene({ userId, projectId, title, shotNote, prompt, model, params, orderIndex, estimatedCost } = {}) {
  const project = await assertProjectOwner(projectId, userId);
  if (!project) return { error: 'PROJECT_NOT_FOUND' };

  let safeOrder = Number.isFinite(Number(orderIndex)) ? parseInt(orderIndex, 10) : null;
  if (safeOrder == null) {
    const [rows] = await db.query(
      'SELECT COALESCE(MAX(order_index), -1) + 1 AS next_index FROM kbit_video_scenes WHERE project_id = ? AND user_id = ?',
      [project, String(userId)]
    );
    safeOrder = Number(rows[0]?.next_index) || 0;
  }

  const [result] = await db.query(
    `INSERT INTO kbit_video_scenes
      (project_id, user_id, order_index, title, shot_note, prompt, model, params_json, estimated_cost)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      project,
      String(userId),
      safeOrder,
      normalizeOptionalText(title, 200),
      normalizeOptionalText(shotNote, 2000),
      normalizeOptionalText(prompt, 4000),
      normalizeOptionalText(model, 128),
      toJsonText(params),
      Number(estimatedCost) || 0
    ]
  );
  return { scene: await getScene(result.insertId, userId) };
}

async function listScenes(userId, projectId) {
  const project = await assertProjectOwner(projectId, userId);
  if (!project) return [];
  const [rows] = await db.query(
    `SELECT ${SCENE_FIELDS} FROM kbit_video_scenes
     WHERE project_id = ? AND user_id = ? ORDER BY order_index ASC, id ASC`,
    [project, String(userId)]
  );
  return rows.map(serialize);
}

async function updateScene(sceneId, userId, patch = {}) {
  const id = clampInt(sceneId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return null;

  const sets = [];
  const params = [];
  const push = (column, value) => {
    if (value === undefined) return;
    sets.push(`${column} = ?`);
    params.push(value);
  };

  if (patch.title !== undefined) push('title', normalizeOptionalText(patch.title, 200));
  if (patch.shotNote !== undefined) push('shot_note', normalizeOptionalText(patch.shotNote, 2000));
  if (patch.prompt !== undefined) push('prompt', normalizeOptionalText(patch.prompt, 4000));
  if (patch.model !== undefined) push('model', normalizeOptionalText(patch.model, 128));
  if (patch.params !== undefined) push('params_json', toJsonText(patch.params));
  if (patch.estimatedCost !== undefined) push('estimated_cost', Number(patch.estimatedCost) || 0);
  if (patch.actualCost !== undefined) push('actual_cost', Number(patch.actualCost) || 0);
  if (patch.orderIndex !== undefined) push('order_index', clampInt(patch.orderIndex, 0, 1000000, 0));
  if (patch.taskId !== undefined) push('task_id', normalizeOptionalText(patch.taskId, 36));
  if (patch.coverUrl !== undefined) push('cover_url', normalizeOptionalText(patch.coverUrl, 2048));
  if (SCENE_STATUS.includes(patch.status)) push('status', patch.status);
  if (REVIEW_STATUS.includes(patch.reviewStatus)) push('review_status', patch.reviewStatus);

  if (sets.length === 0) return { scene: await getScene(id, userId) };

  // 状态类更新自动递增版本号，便于前端判断是否需要重新拉取
  sets.push('version = version + 1');
  params.push(id, String(userId));
  await db.query(
    `UPDATE kbit_video_scenes SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
    params
  );
  return { scene: await getScene(id, userId) };
}

async function deleteScene(sceneId, userId) {
  const id = clampInt(sceneId, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!id) return false;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT id FROM kbit_video_scenes WHERE id = ? AND user_id = ? LIMIT 1',
      [id, String(userId)]
    );
    if (!rows[0]) {
      await conn.rollback();
      return false;
    }
    await conn.query('DELETE FROM kbit_video_scene_assets WHERE scene_id = ? AND user_id = ?', [id, String(userId)]);
    await conn.query('DELETE FROM kbit_video_scenes WHERE id = ? AND user_id = ?', [id, String(userId)]);
    await conn.commit();
    return true;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/**
 * 批量保存画布坐标（P2）
 * 只更新 canvas_x / canvas_y，不递增 version，避免拖动时触发全量刷新。
 */
async function updateScenePositions(userId, projectId, positions = []) {
  const project = await assertProjectOwner(projectId, userId);
  if (!project) return { error: 'PROJECT_NOT_FOUND' };
  if (!Array.isArray(positions) || positions.length === 0) return { error: 'POSITIONS_REQUIRED' };

  const items = positions.map((item) => ({
    sceneId: clampInt(item?.sceneId, 1, Number.MAX_SAFE_INTEGER, 0),
    x: clampInt(item?.x, 0, 100000, 0),
    y: clampInt(item?.y, 0, 100000, 0)
  })).filter((item) => item.sceneId);

  if (items.length === 0) return { error: 'POSITIONS_REQUIRED' };

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (const item of items) {
      await conn.query(
        `UPDATE kbit_video_scenes SET canvas_x = ?, canvas_y = ?
         WHERE id = ? AND project_id = ? AND user_id = ?`,
        [item.x, item.y, item.sceneId, project, String(userId)]
      );
    }
    await conn.commit();
    return { scenes: await listScenes(userId, project) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/** 重排分镜：按传入数组顺序写入 order_index */
async function reorderScenes(userId, projectId, orderedIds = []) {
  const project = await assertProjectOwner(projectId, userId);
  if (!project) return { error: 'PROJECT_NOT_FOUND' };
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return { error: 'ORDER_REQUIRED' };

  const ids = orderedIds.map((v) => clampInt(v, 1, Number.MAX_SAFE_INTEGER, 0)).filter(Boolean);
  if (ids.length !== orderedIds.length) return { error: 'INVALID_ORDER' };

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (let i = 0; i < ids.length; i += 1) {
      await conn.query(
        'UPDATE kbit_video_scenes SET order_index = ? WHERE id = ? AND project_id = ? AND user_id = ?',
        [i, ids[i], project, String(userId)]
      );
    }
    await conn.commit();
    return { scenes: await listScenes(userId, project) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = {
  serialize,
  getScene,
  createScene,
  listScenes,
  updateScene,
  deleteScene,
  reorderScenes,
  updateScenePositions
};
