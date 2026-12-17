/**
 * E-02 素材来源与版本
 * - 复用 B-01：kbit_artifacts / kbit_artifact_versions / kbit_artifact_links
 * - 新生成的 project_media 自动补建 artifact 版本（首次列出时回填）
 * - 追加版本不覆盖旧版本；adopt 只切换 current_version
 */
const db = require('../db');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}
function decodeEntities(value) {
  return String(value == null ? '' : value)
    .replace(/&#x2F;|&#47;/g, '/').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function mediaKind(operation) {
  const op = String(operation || '').toLowerCase();
  if (op.includes('video')) return 'video';
  if (op.includes('audio') || op.includes('music')) return 'audio';
  return 'image';
}
function mapArtifact(row) {
  return { id: Number(row.id), userId: row.user_id, projectId: row.project_id ? Number(row.project_id) : null, kind: row.kind, title: row.title, currentVersion: Number(row.current_version) || 1, createdAt: row.created_at };
}
function mapVersion(row) {
  return {
    id: Number(row.id), artifactId: Number(row.artifact_id), version: Number(row.version),
    taskRunId: row.task_run_id ? Number(row.task_run_id) : null, directionId: row.direction_id ? Number(row.direction_id) : null,
    fileUrl: row.file_url || null, prompt: row.prompt || '', provider: row.provider || null, model: row.model || null,
    params: parseJson(row.params_json, {}), metadata: parseJson(row.metadata_json, {}), adopted: Boolean(row.adopted),
    createdBy: row.created_by || null, createdAt: row.created_at
  };
}

async function insertMediaArtifact(userId, media) {
  const kind = mediaKind(media.operation);
  const title = String(media.prompt || `素材 #${media.id}`).slice(0, 200);
  const [a] = await db.query('INSERT INTO kbit_artifacts (user_id, project_id, kind, title, current_version) VALUES (?, ?, ?, ?, 1)', [userId, media.project_id || null, kind, title]);
  const [v] = await db.query(
    "INSERT INTO kbit_artifact_versions (artifact_id, user_id, project_id, version, file_url, prompt, provider, model, params_json, metadata_json, adopted, created_by) VALUES (?, ?, ?, 1, ?, ?, ?, NULL, ?, ?, 1, ?)",
    [a.insertId, userId, media.project_id || null, media.url || null, String(media.prompt || '').slice(0, 2000), media.provider || null, JSON.stringify({ referenceUrl: media.reference_url || null, mediaId: Number(media.id) }), JSON.stringify({ source: 'project_media' }), userId]
  );
  await db.query('UPDATE kbit_project_media SET artifact_version_id = ? WHERE id = ?', [v.insertId, media.id]);
}

/** 回填尚未关联 artifact 的项目素材（E-02 之前/新生成的 project_media） */
async function backfillMedia(userId, projectId = null) {
  const params = [userId];
  let sql = 'SELECT * FROM kbit_project_media WHERE user_id = ? AND artifact_version_id IS NULL';
  if (projectId) { sql += ' AND project_id = ?'; params.push(projectId); }
  sql += ' ORDER BY id ASC LIMIT 200';
  const [rows] = await db.query(sql, params);
  for (const media of rows) await insertMediaArtifact(userId, media);
  return rows.length;
}

async function listArtifacts(userId, projectId = null) {
  await backfillMedia(userId, projectId);
  const params = [userId];
  let sql = 'SELECT * FROM kbit_artifacts WHERE user_id = ?';
  if (projectId) { sql += ' AND project_id = ?'; params.push(projectId); }
  sql += ' ORDER BY id DESC LIMIT 200';
  const [rows] = await db.query(sql, params);
  const artifacts = [];
  for (const row of rows) {
    const [versions] = await db.query('SELECT * FROM kbit_artifact_versions WHERE artifact_id = ? AND user_id = ? ORDER BY version DESC LIMIT 50', [row.id, userId]);
    artifacts.push({ ...mapArtifact(row), versionCount: versions.length, versions: versions.map(mapVersion) });
  }
  return artifacts;
}

async function getArtifact(userId, artifactId) {
  const [rows] = await db.query('SELECT * FROM kbit_artifacts WHERE id = ? AND user_id = ? LIMIT 1', [artifactId, userId]);
  if (!rows[0]) throw bad('ARTIFACT_NOT_FOUND', '产物不存在或无权访问');
  const [versions] = await db.query('SELECT * FROM kbit_artifact_versions WHERE artifact_id = ? AND user_id = ? ORDER BY version DESC LIMIT 100', [artifactId, userId]);
  const mapped = [];
  for (const v of versions) {
    const [links] = await db.query('SELECT id, ref_type, ref_id, note FROM kbit_artifact_links WHERE artifact_version_id = ? AND user_id = ? ORDER BY id DESC LIMIT 50', [v.id, userId]);
    mapped.push({ ...mapVersion(v), links: links.map((l) => ({ id: Number(l.id), refType: l.ref_type, refId: Number(l.ref_id), note: l.note || '' })) });
  }
  return { ...mapArtifact(rows[0]), versions: mapped };
}

async function createArtifact(userId, { projectId = null, kind = 'image', title = '', fileUrl = null, prompt = '', provider = null, model = null, params = {}, metadata = {}, taskRunId = null, directionId = null } = {}) {
  const safeTitle = decodeEntities(title).trim().slice(0, 200);
  if (!safeTitle) throw bad('VALIDATION_FAILED', '产物标题不能为空');
  const [a] = await db.query('INSERT INTO kbit_artifacts (user_id, project_id, kind, title, current_version) VALUES (?, ?, ?, ?, 1)', [userId, projectId, String(kind || 'image'), safeTitle]);
  const [v] = await db.query(
    "INSERT INTO kbit_artifact_versions (artifact_id, user_id, project_id, version, task_run_id, direction_id, file_url, prompt, provider, model, params_json, metadata_json, adopted, created_by) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)",
    [a.insertId, userId, projectId, taskRunId, directionId, decodeEntities(fileUrl) || null, decodeEntities(prompt).slice(0, 2000), decodeEntities(provider) || null, decodeEntities(model) || null, JSON.stringify(params || {}), JSON.stringify(metadata || {}), userId]
  );
  return getArtifact(userId, a.insertId);
}

async function addVersion(userId, artifactId, { fileUrl = null, prompt = '', provider = null, model = null, params = {}, metadata = {}, taskRunId = null, directionId = null, adopt = true } = {}) {
  const [rows] = await db.query('SELECT * FROM kbit_artifacts WHERE id = ? AND user_id = ? LIMIT 1', [artifactId, userId]);
  if (!rows[0]) throw bad('ARTIFACT_NOT_FOUND', '产物不存在或无权访问');
  const [vrows] = await db.query('SELECT MAX(version) AS v FROM kbit_artifact_versions WHERE artifact_id = ? AND user_id = ?', [artifactId, userId]);
  const next = Math.max(Number(rows[0].current_version) || 1, Number(vrows[0]?.v) || 0) + 1;
  const [insert] = await db.query(
    "INSERT INTO kbit_artifact_versions (artifact_id, user_id, project_id, version, task_run_id, direction_id, file_url, prompt, provider, model, params_json, metadata_json, adopted, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [artifactId, userId, rows[0].project_id || null, next, taskRunId, directionId, decodeEntities(fileUrl) || null, decodeEntities(prompt).slice(0, 2000), decodeEntities(provider) || null, decodeEntities(model) || null, JSON.stringify(params || {}), JSON.stringify(metadata || {}), adopt ? 1 : 0, userId]
  );
  if (adopt) {
    await db.query('UPDATE kbit_artifact_versions SET adopted = 0 WHERE artifact_id = ? AND user_id = ? AND id <> ?', [artifactId, userId, insert.insertId]);
    await db.query('UPDATE kbit_artifacts SET current_version = ? WHERE id = ? AND user_id = ?', [next, artifactId, userId]);
  }
  const [fresh] = await db.query('SELECT * FROM kbit_artifact_versions WHERE id = ? LIMIT 1', [insert.insertId]);
  return mapVersion(fresh[0]);
}

async function adoptVersion(userId, versionId) {
  const [rows] = await db.query('SELECT * FROM kbit_artifact_versions WHERE id = ? AND user_id = ? LIMIT 1', [versionId, userId]);
  if (!rows[0]) throw bad('ARTIFACT_VERSION_NOT_FOUND', '产物版本不存在或无权访问');
  await db.query('UPDATE kbit_artifact_versions SET adopted = 0 WHERE artifact_id = ? AND user_id = ?', [rows[0].artifact_id, userId]);
  await db.query('UPDATE kbit_artifact_versions SET adopted = 1 WHERE id = ? AND user_id = ?', [versionId, userId]);
  await db.query('UPDATE kbit_artifacts SET current_version = ? WHERE id = ? AND user_id = ?', [rows[0].version, rows[0].artifact_id, userId]);
  return getArtifact(userId, rows[0].artifact_id);
}

async function addLink(userId, versionId, { refType = 'task_run', refId = null, note = '' } = {}) {
  const [rows] = await db.query('SELECT id FROM kbit_artifact_versions WHERE id = ? AND user_id = ? LIMIT 1', [versionId, userId]);
  if (!rows[0]) throw bad('ARTIFACT_VERSION_NOT_FOUND', '产物版本不存在或无权访问');
  if (!refType || !refId) throw bad('VALIDATION_FAILED', '缺少引用类型或引用 ID');
  const REF_TYPES = ['source_chunk', 'source_asset', 'skill_version', 'direction', 'task_run', 'design_brief_version'];
  if (!REF_TYPES.includes(String(refType))) throw bad('VALIDATION_FAILED', '不支持的来源引用类型');
  const [r] = await db.query('INSERT INTO kbit_artifact_links (user_id, artifact_version_id, ref_type, ref_id, note) VALUES (?, ?, ?, ?, ?)', [userId, versionId, String(refType), Number(refId), String(note || '').slice(0, 500)]);
  return { id: Number(r.insertId), versionId: Number(versionId), refType, refId: Number(refId), note: String(note || '') };
}

module.exports = { listArtifacts, getArtifact, createArtifact, addVersion, adoptVersion, addLink, backfillMedia };
