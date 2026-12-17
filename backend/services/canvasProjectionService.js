/**
 * B-07 画布投影（过渡实现）
 * - 画布卡片仍以 jobId 作为事实引用；读取画布时从后端 job 事实重建卡片状态/输出
 * - 只覆盖卡片状态/输出等事实字段，不改位置/大小/布局；删除/重开不改变后端事实
 * - 通过功能开关 CANVAS_PROJECTION 启用，关闭时保持旧快照读取
 */
const db = require('../db');
const flags = require('./featureFlags');
const rbac = require('./rbacService');
const jobRunner = require('./jobRunner');
const deliveryService = require('./deliveryService');

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function mapJobStatus(status) {
  if (status === 'succeeded') return 'succeeded';
  if (status === 'failed' || status === 'cancelled') return 'failed';
  return 'running';
}

async function projectSnapshot(userId, snapshot) {
  const clone = JSON.parse(JSON.stringify(snapshot));
  const store = clone?.editor?.document?.store;
  let projected = 0;
  if (!store || typeof store !== 'object') return { snapshot: clone, projected };
  const cards = Object.values(store).filter((record) => record && record.typeName === 'shape' && record.type === 'studio-card');
  for (const card of cards) {
    const props = card.props;
    if (!props) continue;
    const ref = card.meta && card.meta.studioRef ? card.meta.studioRef : null;

    if (ref && ref.type === 'task_run' && ref.id) {
      let run = null;
      try {
        const [rows] = await db.query('SELECT id, status, output_json, error_message FROM kbit_task_runs WHERE id = ? AND user_id = ? LIMIT 1', [ref.id, userId]);
        run = rows[0] || null;
      } catch { run = null; }
      if (!run) continue;
      const output = parseJson(run.output_json, {});
      if (run.status === 'succeeded') {
        props.status = 'succeeded';
        if (typeof output.text === 'string') props.text = output.text;
        if (Array.isArray(output.images)) props.imagesJson = JSON.stringify(output.images);
        if (Array.isArray(output.videos) && output.videos[0]?.url) props.videoUrl = output.videos[0].url;
        if (Array.isArray(output.files) && output.files[0]?.url) props.fileUrl = output.files[0].url;
        props.error = '';
      } else if (['failed', 'cancelled', 'blocked'].includes(run.status)) {
        props.status = 'failed';
        props.error = String(run.error_message || '任务运行未成功').slice(0, 500);
      } else {
        props.status = 'running';
      }
      projected += 1;
      continue;
    }

    if (ref && ref.type === 'task' && ref.id) {
      let task = null;
      try {
        const [rows] = await db.query('SELECT id, status, output_json, blocked_reason FROM kbit_brief_items WHERE id = ? AND user_id = ? LIMIT 1', [ref.id, userId]);
        task = rows[0] || null;
      } catch { task = null; }
      if (!task) continue;
      const output = parseJson(task.output_json, {});
      if (task.status === 'done' || task.status === 'review') props.status = 'succeeded';
      else if (task.status === 'failed' || task.status === 'cancelled' || task.status === 'blocked') props.status = 'failed';
      else props.status = 'running';
      if (typeof output.text === 'string') props.text = output.text;
      if (task.status === 'failed' || task.status === 'cancelled' || task.status === 'blocked') props.error = String(task.blocked_reason || output.error || '任务未成功').slice(0, 500);
      else if (task.status === 'done' || task.status === 'review') props.error = '';
      projected += 1;
      continue;
    }

    if (ref && ref.type === 'deliverable' && ref.id) {
      let version = null;
      try {
        const [rows] = await db.query('SELECT id, title, status, file_url FROM kbit_deliverable_versions WHERE id = ? AND user_id = ? LIMIT 1', [ref.id, userId]);
        version = rows[0] || null;
      } catch { version = null; }
      if (!version) continue;
      props.status = version.status === 'final' ? 'succeeded' : 'running';
      if (version.file_url) props.fileUrl = version.file_url;
      if (version.status === 'final') props.error = '';
      projected += 1;
      continue;
    }

    if (!props.jobId) continue;
    let job = null;
    try { job = await jobRunner.getJob(props.jobId); } catch { job = null; }
    if (!job || String(job.user_id || '') !== String(userId)) continue;
    const output = parseJson(job.output_json, {});
    props.status = mapJobStatus(job.status);
    if (job.status === 'succeeded') {
      if (typeof output.text === 'string') props.text = output.text;
      if (Array.isArray(output.images)) props.imagesJson = JSON.stringify(output.images);
      if (Array.isArray(output.videos) && output.videos[0]?.url) props.videoUrl = output.videos[0].url;
      if (Array.isArray(output.files) && output.files[0]?.url) props.fileUrl = output.files[0].url;
      props.error = '';
    } else if (job.status === 'failed' || job.status === 'cancelled') {
      props.error = String(job.error_message || (job.status === 'cancelled' ? '已取消' : '任务失败')).slice(0, 500);
    }
    projected += 1;
  }
  return { snapshot: clone, projected };
}

async function getProjection(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const [projects] = await db.query('SELECT id, name FROM kbit_studio_projects WHERE id = ? LIMIT 1', [projectId]);
    if (!projects[0]) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND', details: undefined });
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND', details: undefined });
  } else {
    const [projects] = await db.query('SELECT id, name FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
    if (!projects[0]) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND', details: undefined });
  }
  const [tasks] = useRbac
    ? await db.query(
        `SELECT i.id, i.brief_id, i.seq, i.kind, i.title, i.status, i.stale, i.job_id, i.updated_at
           FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE b.project_id = ? ORDER BY i.id DESC LIMIT 100`,
        [projectId]
      )
    : await db.query(
        `SELECT i.id, i.brief_id, i.seq, i.kind, i.title, i.status, i.stale, i.job_id, i.updated_at
           FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
          WHERE b.project_id = ? AND b.user_id = ? AND i.user_id = ?
          ORDER BY i.id DESC LIMIT 100`,
        [projectId, userId, userId]
      );
  const [runs] = useRbac
    ? await db.query(
        `SELECT r.id, r.task_id, r.run_no, r.status, r.provider, r.model, r.job_id, r.error_code, r.error_message, r.created_at, r.finished_at,
                i.title AS task_title, i.kind AS task_kind
           FROM kbit_task_runs r LEFT JOIN kbit_brief_items i ON i.id = r.task_id
          WHERE r.project_id = ? ORDER BY r.id DESC LIMIT 50`,
        [projectId]
      )
    : await db.query(
        `SELECT r.id, r.task_id, r.run_no, r.status, r.provider, r.model, r.job_id, r.error_code, r.error_message, r.created_at, r.finished_at,
                i.title AS task_title, i.kind AS task_kind
           FROM kbit_task_runs r LEFT JOIN kbit_brief_items i ON i.id = r.task_id AND i.user_id = r.user_id
          WHERE r.user_id = ? AND r.project_id = ? ORDER BY r.id DESC LIMIT 50`,
        [userId, projectId]
      );
  let delivery = null;
  try { delivery = await deliveryService.getDeliveryState(userId, projectId); } catch { delivery = null; }
  return {
    projectId: Number(projectId),
    tasks: tasks.map((row) => ({
      id: Number(row.id), briefId: Number(row.brief_id), seq: row.seq, kind: row.kind, title: row.title, status: row.status,
      stale: Boolean(row.stale), jobId: row.job_id || null, updatedAt: row.updated_at
    })),
    taskRuns: runs.map((row) => ({
      id: Number(row.id), taskId: Number(row.task_id), runNo: Number(row.run_no), status: row.status,
      provider: row.provider, model: row.model, jobId: row.job_id || null,
      taskTitle: row.task_title || null, taskKind: row.task_kind || null,
      errorCode: row.error_code || null, errorMessage: row.error_message || null, createdAt: row.created_at, finishedAt: row.finished_at
    })),
    delivery: delivery ? {
      g3: delivery.g3,
      versions: delivery.versions.map((v) => ({
        id: v.id, title: v.title, formats: v.formats, version: v.version, status: v.status, fileUrl: v.fileUrl, approvedAt: v.approvedAt
      }))
    } : null
  };
}

async function applyCommand(userId, projectId, { documentId, command, shapeId, refType = null, refId = null } = {}) {
  const useRbac = flags.isEnabled('RBAC');
  const fail = (code, message) => Object.assign(new Error(message), { code });
  if (!documentId || !shapeId || !['attach_ref', 'detach_ref', 'delete_card'].includes(command)) {
    throw fail('VALIDATION_FAILED', '缺少画布命令参数');
  }
  const [docs] = useRbac
    ? await db.query('SELECT id, project_id, snapshot_json FROM kbit_studio_documents WHERE id = ? LIMIT 1', [documentId])
    : await db.query('SELECT id, project_id, snapshot_json FROM kbit_studio_documents WHERE id = ? AND user_id = ? LIMIT 1', [documentId, userId]);
  if (!docs[0] || Number(docs[0].project_id) !== Number(projectId)) throw fail('NOT_FOUND', '画布不存在或不属于该项目');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!['owner', 'editor'].includes(role)) throw fail('RBAC_FORBIDDEN', '只有项目 owner/editor 可以修改画布');
  }
  let snapshot;
  try { snapshot = JSON.parse(docs[0].snapshot_json); } catch { throw fail('VALIDATION_FAILED', '画布快照无法解析'); }
  const store = snapshot?.editor?.document?.store;
  if (!store) throw fail('VALIDATION_FAILED', '画布快照缺少 store');
  const shape = Object.values(store).find((record) => record && record.id === shapeId && record.typeName === 'shape' && record.type === 'studio-card');
  if (!shape) throw fail('NOT_FOUND', '卡片不存在');

  if (command === 'delete_card') {
    const entry = Object.entries(store).find(([, record]) => record && record.id === shapeId);
    if (entry) delete store[entry[0]];
    let removedBindings = 0;
    for (const [key, record] of Object.entries(store)) {
      if (record && record.typeName === 'binding' && (record.fromId === shapeId || record.toId === shapeId)) {
        delete store[key];
        removedBindings += 1;
      }
    }
    await db.query(
      useRbac
        ? 'UPDATE kbit_studio_documents SET snapshot_json = ?, version = version + 1 WHERE id = ?'
        : 'UPDATE kbit_studio_documents SET snapshot_json = ?, version = version + 1 WHERE id = ? AND user_id = ?',
      useRbac ? [JSON.stringify(snapshot), documentId] : [JSON.stringify(snapshot), documentId, userId]
    );
    return { ok: true, command, documentId: Number(documentId), shapeId, deleted: true, removedBindings };
  }

  if (command === 'attach_ref') {
    if (!['job', 'task', 'deliverable', 'task_run'].includes(refType) || !refId) throw fail('VALIDATION_FAILED', '不支持的引用类型');
    if (refType === 'task') {
      const [rows] = useRbac
        ? await db.query(
            `SELECT i.id FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
              WHERE i.id = ? AND b.project_id = ? LIMIT 1`,
            [refId, projectId]
          )
        : await db.query(
            `SELECT i.id FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
              WHERE i.id = ? AND i.user_id = ? AND b.user_id = ? AND b.project_id = ? LIMIT 1`,
            [refId, userId, userId, projectId]
          );
      if (!rows[0]) throw fail('VALIDATION_FAILED', '任务不属于该项目');
    } else if (refType === 'deliverable') {
      const [rows] = useRbac
        ? await db.query('SELECT id FROM kbit_deliverable_versions WHERE id = ? AND project_id = ? LIMIT 1', [refId, projectId])
        : await db.query('SELECT id FROM kbit_deliverable_versions WHERE id = ? AND user_id = ? AND project_id = ? LIMIT 1', [refId, userId, projectId]);
      if (!rows[0]) throw fail('VALIDATION_FAILED', '交付版本不属于该项目');
    } else if (refType === 'task_run') {
      const [rows] = useRbac
        ? await db.query('SELECT id FROM kbit_task_runs WHERE id = ? AND project_id = ? LIMIT 1', [refId, projectId])
        : await db.query('SELECT id FROM kbit_task_runs WHERE id = ? AND user_id = ? AND project_id = ? LIMIT 1', [refId, userId, projectId]);
      if (!rows[0]) throw fail('VALIDATION_FAILED', '任务运行不属于该项目');
    } else {
      const [rows] = await db.query('SELECT job_id FROM kbit_jobs WHERE job_id = ? AND user_id = ? LIMIT 1', [refId, userId]);
      if (!rows[0]) throw fail('VALIDATION_FAILED', '任务运行记录不存在');
    }
    shape.meta = { ...(shape.meta || {}), studioRef: { type: refType, id: String(refId) } };
  } else {
    if (shape.meta && shape.meta.studioRef) {
      const nextMeta = { ...shape.meta };
      delete nextMeta.studioRef;
      shape.meta = nextMeta;
    }
  }

  await db.query(
      useRbac
        ? 'UPDATE kbit_studio_documents SET snapshot_json = ?, version = version + 1 WHERE id = ?'
        : 'UPDATE kbit_studio_documents SET snapshot_json = ?, version = version + 1 WHERE id = ? AND user_id = ?',
      useRbac ? [JSON.stringify(snapshot), documentId] : [JSON.stringify(snapshot), documentId, userId]
    );
  return { ok: true, command, documentId: Number(documentId), shapeId, ref: shape.meta?.studioRef || null };
}

module.exports = { projectSnapshot, getProjection, applyCommand };
