/**
 * B-07 画布投影（过渡实现）
 * - 画布卡片仍以 jobId 作为事实引用；读取画布时从后端 job 事实重建卡片状态/输出
 * - 只覆盖卡片状态/输出等事实字段，不改位置/大小/布局；删除/重开不改变后端事实
 * - 通过功能开关 CANVAS_PROJECTION 启用，关闭时保持旧快照读取
 */
const db = require('../db');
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
    if (!props || !props.jobId) continue;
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
  const [projects] = await db.query('SELECT id, name FROM kbit_studio_projects WHERE id = ? AND user_id = ? LIMIT 1', [projectId, userId]);
  if (!projects[0]) throw Object.assign(new Error('项目不存在或无权访问'), { code: 'PROJECT_NOT_FOUND', details: undefined });
  const [tasks] = await db.query(
    `SELECT i.id, i.brief_id, i.seq, i.kind, i.title, i.status, i.stale, i.job_id, i.updated_at
       FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE b.project_id = ? AND b.user_id = ? AND i.user_id = ?
      ORDER BY i.id DESC LIMIT 100`,
    [projectId, userId, userId]
  );
  const [runs] = await db.query(
    `SELECT id, task_id, run_no, status, provider, model, job_id, error_code, error_message, created_at, finished_at
       FROM kbit_task_runs WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 50`,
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

module.exports = { projectSnapshot, getProjection };
