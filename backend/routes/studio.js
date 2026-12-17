/**
 * Studio 项目与画布快照接口
 * 挂载：/api/studio
 * 说明：画布只是视图，业务真相存于 snapshot_json，可序列化、可恢复。
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireStudioUser } = require('../services/studioAuth');
const flags = require('../services/featureFlags');
const rbac = require('../services/rbacService');
const canvasProjection = require('../services/canvasProjectionService');

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

// ---------- 项目空间 ----------
router.get('/projects', requireStudioUser, async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, name, description, template_key, status, created_at, updated_at FROM kbit_studio_projects WHERE user_id = ? AND status = 'active' ORDER BY updated_at DESC",
      [req.studioUser.userId]
    );
    res.json({ projects: rows });
  } catch (err) {
    console.error('[Studio] 项目列表失败:', err.message);
    res.status(500).json({ error: { code: 'PROJECT_LIST_FAILED', message: '项目列表加载失败，请确认数据库已迁移' } });
  }
});

router.post('/projects', requireStudioUser, async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 200);
  if (!name) return fail(res, 400, 'NAME_REQUIRED', '请填写项目名称');
  try {
    const [result] = await db.query(
      'INSERT INTO kbit_studio_projects (user_id, name, description, template_key) VALUES (?, ?, ?, ?)',
      [req.studioUser.userId, name, String(req.body?.description || '').slice(0, 2000), req.body?.templateKey || null]
    );
    res.json({ project: { id: result.insertId, name } });
  } catch (err) {
    console.error('[Studio] 项目创建失败:', err.message);
    res.status(500).json({ error: { code: 'PROJECT_CREATE_FAILED', message: '项目创建失败' } });
  }
});

router.patch('/projects/:id', requireStudioUser, async (req, res) => {
  const fields = [];
  const params = [];
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    fields.push('name = ?');
    params.push(req.body.name.trim().slice(0, 200));
  }
  if (typeof req.body?.description === 'string') {
    fields.push('description = ?');
    params.push(req.body.description.slice(0, 2000));
  }
  if (req.body?.status === 'archived' || req.body?.status === 'active') {
    fields.push('status = ?');
    params.push(req.body.status);
  }
  if (fields.length === 0) return fail(res, 400, 'NOTHING_TO_UPDATE', '没有可更新的字段');

  try {
    params.push(req.params.id, req.studioUser.userId);
    const [result] = await db.query(`UPDATE kbit_studio_projects SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`, params);
    if (result.affectedRows === 0) return fail(res, 404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问');
    res.json({ success: true });
  } catch (err) {
    console.error('[Studio] 项目更新失败:', err.message);
    res.status(500).json({ error: { code: 'PROJECT_UPDATE_FAILED', message: '项目更新失败' } });
  }
});

// ---------- 画布快照 ----------
router.get('/documents', requireStudioUser, async (req, res) => {
  try {
    const useRbac = flags.isEnabled('RBAC');
    const params = useRbac ? [req.studioUser.userId, req.studioUser.userId] : [req.studioUser.userId];
    let sql = useRbac
      ? 'SELECT id, project_id, title, thumb_url, version, updated_at FROM kbit_studio_documents WHERE (user_id = ? OR EXISTS (SELECT 1 FROM kbit_project_members m WHERE m.project_id = kbit_studio_documents.project_id AND m.user_id = ?))'
      : 'SELECT id, project_id, title, thumb_url, version, updated_at FROM kbit_studio_documents WHERE user_id = ?';
    if (req.query.projectId) {
      sql += ' AND project_id = ?';
      params.push(req.query.projectId);
    }
    sql += ' ORDER BY updated_at DESC LIMIT 50';
    const [rows] = await db.query(sql, params);
    res.json({ documents: rows });
  } catch (err) {
    console.error('[Studio] 画布列表失败:', err.message);
    res.status(500).json({ error: { code: 'DOC_LIST_FAILED', message: '画布列表加载失败' } });
  }
});

router.get('/documents/:id', requireStudioUser, async (req, res) => {
  try {
    const useRbac = flags.isEnabled('RBAC');
    const [rows] = useRbac
      ? await db.query('SELECT * FROM kbit_studio_documents WHERE id = ? LIMIT 1', [req.params.id])
      : await db.query('SELECT * FROM kbit_studio_documents WHERE id = ? AND user_id = ? LIMIT 1', [req.params.id, req.studioUser.userId]);
    if (rows.length === 0) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
    if (useRbac) {
      if (rows[0].project_id) {
        const role = await rbac.getRole(req.studioUser.userId, Number(rows[0].project_id));
        if (!role) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
      } else if (String(rows[0].user_id) !== String(req.studioUser.userId)) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
    }
    const row = rows[0];
    let snapshot = null;
    try { snapshot = row.snapshot_json ? JSON.parse(row.snapshot_json) : null; } catch { snapshot = null; }
    let projection = null;
    if (flags.isEnabled('CANVAS_PROJECTION') && snapshot) {
      try {
        const result = await canvasProjection.projectSnapshot(req.studioUser.userId, snapshot);
        snapshot = result.snapshot;
        projection = { projectedCards: result.projected, source: 'backend_facts' };
      } catch (err) {
        console.warn('[Studio] 画布投影失败，回退旧快照:', err.message);
      }
    }
    res.json({ document: { id: row.id, projectId: row.project_id, title: row.title, snapshot, thumbUrl: row.thumb_url, version: row.version, updatedAt: row.updated_at, projection } });
  } catch (err) {
    console.error('[Studio] 画布读取失败:', err.message);
    res.status(500).json({ error: { code: 'DOC_READ_FAILED', message: '画布读取失败' } });
  }
});

// 保存（有 id 则更新，无 id 则新建）
router.post('/documents', requireStudioUser, async (req, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  const title = String(req.body?.title || '未命名画布').slice(0, 200);
  const projectId = req.body?.projectId || null;
  const snapshot = req.body?.snapshot;
  if (!snapshot || typeof snapshot !== 'object') return fail(res, 400, 'SNAPSHOT_REQUIRED', '画布快照不能为空');
  const snapshotJson = JSON.stringify(snapshot);
  const userId = req.studioUser.userId;
  const useRbac = flags.isEnabled('RBAC');
  try {
    if (useRbac) {
      if (id) {
        const [docRows] = await db.query('SELECT id, user_id, project_id FROM kbit_studio_documents WHERE id = ? LIMIT 1', [id]);
        if (!docRows[0]) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
        if (docRows[0].project_id) {
          const role = await rbac.getRole(userId, Number(docRows[0].project_id));
          if (!['owner', 'editor'].includes(role)) return fail(res, 403, 'RBAC_FORBIDDEN', '无权修改该画布');
        } else if (String(docRows[0].user_id) !== String(userId)) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
        const [result] = await db.query('UPDATE kbit_studio_documents SET title = ?, snapshot_json = ?, version = version + 1 WHERE id = ?', [title, snapshotJson, id]);
        if (result.affectedRows === 0) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
        return res.json({ success: true, id });
      }
      if (projectId) {
        const role = await rbac.getRole(userId, Number(projectId));
        if (!['owner', 'editor'].includes(role)) return fail(res, 403, 'RBAC_FORBIDDEN', '无权在该项目创建画布');
      }
    }
    if (id) {
      const [result] = await db.query('UPDATE kbit_studio_documents SET title = ?, snapshot_json = ?, version = version + 1 WHERE id = ? AND user_id = ?', [title, snapshotJson, id, userId]);
      if (result.affectedRows === 0) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
      return res.json({ success: true, id });
    }
    const [result] = await db.query('INSERT INTO kbit_studio_documents (user_id, project_id, title, snapshot_json) VALUES (?, ?, ?, ?)', [userId, projectId, title, snapshotJson]);
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    console.error('[Studio] 画布保存失败:', err.message);
    res.status(500).json({ error: { code: 'DOC_SAVE_FAILED', message: '画布保存失败' } });
  }
});

// B-07：项目事实投影（任务/运行/交付版本），画布节点可据此刷新，不改变布局
router.get('/projects/:id/canvas-projection', requireStudioUser, async (req, res) => {
  try {
    res.json(await canvasProjection.getProjection(req.studioUser.userId, Number(req.params.id)));
  } catch (err) {
    if (err.code === 'PROJECT_NOT_FOUND') return fail(res, 404, 'PROJECT_NOT_FOUND', '项目不存在或无权访问');
    console.error('[Studio] 画布投影读取失败:', err.message);
    res.status(500).json({ error: { code: 'CANVAS_PROJECTION_FAILED', message: '画布投影读取失败' } });
  }
});

// B-07：画布命令（只改引用，不改后端事实与布局位置）
router.post('/projects/:id/canvas/commands', requireStudioUser, async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await canvasProjection.applyCommand(req.studioUser.userId, Number(req.params.id), {
      documentId: body.documentId,
      command: body.command,
      shapeId: body.shapeId,
      refType: body.refType,
      refId: body.refId
    }));
  } catch (err) {
    if (err.code === 'NOT_FOUND') return fail(res, 404, 'NOT_FOUND', err.message);
    if (err.code === 'VALIDATION_FAILED') return fail(res, 400, 'VALIDATION_FAILED', err.message);
    console.error('[Studio] 画布命令失败:', err.message);
    res.status(500).json({ error: { code: 'CANVAS_COMMAND_FAILED', message: '画布命令失败' } });
  }
});

router.delete('/documents/:id', requireStudioUser, async (req, res) => {
  try {
    const useRbac = flags.isEnabled('RBAC');
    if (useRbac) {
      const [rows] = await db.query('SELECT id, user_id, project_id FROM kbit_studio_documents WHERE id = ? LIMIT 1', [req.params.id]);
      if (!rows[0]) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
      if (rows[0].project_id) {
        const role = await rbac.getRole(req.studioUser.userId, Number(rows[0].project_id));
        if (!['owner', 'editor'].includes(role)) return fail(res, 403, 'RBAC_FORBIDDEN', '无权删除该画布');
      } else if (String(rows[0].user_id) !== String(req.studioUser.userId)) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
      await db.query('DELETE FROM kbit_studio_documents WHERE id = ?', [req.params.id]);
      return res.json({ success: true });
    }
    const [result] = await db.query('DELETE FROM kbit_studio_documents WHERE id = ? AND user_id = ?', [req.params.id, req.studioUser.userId]);
    if (result.affectedRows === 0) return fail(res, 404, 'DOC_NOT_FOUND', '画布不存在或无权访问');
    res.json({ success: true });
  } catch (err) {
    console.error('[Studio] 画布删除失败:', err.message);
    res.status(500).json({ error: { code: 'DOC_DELETE_FAILED', message: '画布删除失败' } });
  }
});

module.exports = router;
