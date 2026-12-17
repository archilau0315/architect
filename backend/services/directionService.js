/**
 * B-03 方向 + G2
 * - 基于已确认（G1）的设计 Brief 版本生成 2–3 个并列方向并持久化
 * - 选定一个方向 = G2 确认（kbit_reviews gate=g2 + kbit_audit_logs）
 * - 重新选择保留历史（旧方向 archived + superseded_by）
 * - G2 与 Brief 版本绑定：Brief 修订后需重新生成/选定方向
 */
const db = require('../db');
const designBrief = require('./designBriefService');
const staleService = require('./staleService');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function label(direction) {
  return { id: Number(direction.id), title: direction.title, status: direction.status };
}

async function audit(userId, projectId, action, directionId, summary, detail = {}, connection = null) {
  const runner = connection || db;
  try {
    await runner.query(
      'INSERT INTO kbit_audit_logs (user_id, project_id, actor_type, actor_id, action, target_type, target_id, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, projectId, 'user', userId, action, 'direction', String(directionId), String(summary || '').slice(0, 500), JSON.stringify(detail || {})]
    );
  } catch { /* 审计失败不阻断 */ }
}

function mapDirection(row) {
  if (!row) return null;
  const payload = parseJson(row.payload_json, {});
  return {
    id: Number(row.id),
    projectId: Number(row.project_id),
    briefVersionId: row.brief_version_id ? Number(row.brief_version_id) : null,
    title: row.title,
    summary: row.summary || '',
    payload,
    status: row.status,
    decidedBy: row.decided_by || null,
    decidedAt: row.decided_at || null,
    supersededBy: row.superseded_by ? Number(row.superseded_by) : null,
    createdAt: row.created_at
  };
}

async function currentBriefVersion(userId, projectId) {
  const state = await designBrief.getBriefState(userId, projectId);
  if (!state.brief || !state.currentVersion) {
    throw bad('GATE_PENDING', '请先生成并确认设计 Brief（G1）', { gate: 'g1', projectId: Number(projectId) });
  }
  if (state.currentVersion.status !== 'confirmed') {
    throw bad('GATE_PENDING', '设计 Brief 尚未确认（G1），不能生成方向', { gate: 'g1', projectId: Number(projectId) });
  }
  return { state, version: state.currentVersion };
}

function fieldValue(fields, key) {
  const value = fields?.[key]?.value;
  return value == null || value === '' ? null : value;
}

function buildCandidates(version, fields) {
  const totalArea = fieldValue(fields, 'totalArea');
  const floors = fieldValue(fields, 'floors');
  const bedrooms = fieldValue(fields, 'bedrooms');
  const bathrooms = fieldValue(fields, 'bathrooms');
  const cars = fieldValue(fields, 'cars');
  const lotW = fieldValue(fields, 'lotW');
  const lotH = fieldValue(fields, 'lotH');
  const levelDrop = fieldValue(fields, 'levelDrop');
  const missing = (version.missing || []).map((item) => item.label);
  const facts = { totalArea, floors, bedrooms, bathrooms, cars, lotW, lotH, levelDrop, missing };
  const areaText = totalArea ? `约 ${totalArea}㎡` : '面积待补';
  const floorsText = floors ? `${floors} 层` : '层数待补';
  const siteText = (lotW && lotH) ? `地块约 ${lotW}×${lotH}m` : '地块尺寸待补';
  const dropText = levelDrop != null ? `高差约 ${levelDrop}m` : '场地高差待补';

  const base = { briefVersionId: version.id, briefVersion: version.version, facts, source: { briefVersionId: version.id, confirmedAt: version.confirmedAt || null } };
  const footprint = totalArea && floors ? Math.round(totalArea / floors) : null;

  return [
    {
      ...base,
      title: '横向展开 · 院落起居',
      summary: `${siteText}，${floorsText}、${areaText}。以横向体量围合中央院落，主要起居空间面向院落展开，适合重视家庭公共生活与在地气候的住宅。`,
      payload: {
        ...base,
        styleKey: 'courtyard',
        keywords: ['院落', '横向展开', '家庭中心'],
        massing: { strategy: '横向围合', footprint: footprint ? `${footprint}㎡` : '待补', orientation: '主要起居朝南/景观面' },
        program: { bedrooms: bedrooms ?? '待补', bathrooms: bathrooms ?? '待补', cars: cars ?? '待补' },
        materials: ['白色质感涂料', '木饰面', '深灰金属屋面'],
        landscape: '中央院落 + 入口灰空间 + 后院私密花园',
        pros: ['公共空间完整', '院落改善采光通风', '体量对场地友好'],
        cons: ['占地相对较大', '院落维护成本'],
        comparison: { landUse: '中', cost: '中', privacy: '中高', flexibility: '高' },
        assumptions: missing
      }
    },
    {
      ...base,
      title: '垂直叠院 · 露台生活',
      summary: `${siteText}，${floorsText}、${areaText}、${dropText}。将院落竖向叠加为露台，压缩占地、争取景观面，适合需要更多私密层次或高差明显的场地。`,
      payload: {
        ...base,
        styleKey: 'terrace',
        keywords: ['垂直叠院', '露台', '景观最大化'],
        massing: { strategy: '竖向叠加', footprint: footprint ? `${footprint * 0.8}㎡（较紧凑）` : '待补', orientation: '逐层退台朝景观面' },
        program: { bedrooms: bedrooms ?? '待补', bathrooms: bathrooms ?? '待补', cars: cars ?? '待补' },
        materials: ['浅灰石材', '木格栅', '玻璃栏板'],
        landscape: '屋顶花园 + 层层露台 + 垂直绿化',
        pros: ['占地更紧凑', '景观面多', '私密层次丰富'],
        cons: ['楼梯/电梯成本高', '结构与防水要求高'],
        comparison: { landUse: '低', cost: '中高', privacy: '高', flexibility: '中' }
      }
    },
    {
      ...base,
      title: '克制现代 · 双翼错落',
      summary: `${siteText}，${floorsText}、${areaText}。以两个错落体量区分公共与私密，中部以连廊/玻璃厅连接，造型克制、分区清晰。`,
      payload: {
        ...base,
        styleKey: 'split-wing',
        keywords: ['双翼错落', '公私分区', '克制现代'],
        massing: { strategy: '双翼错落', footprint: footprint ? `${footprint}㎡` : '待补', orientation: '两翼分别朝景观与庭院' },
        program: { bedrooms: bedrooms ?? '待补', bathrooms: bathrooms ?? '待补', cars: cars ?? '待补' },
        materials: ['灰色混凝土', '金属窗框', '木材局部点缀'],
        landscape: '前院礼仪 + 中部连接庭院 + 后部私密花园',
        pros: ['公私分区清晰', '造型识别度', '两翼均可获得景观'],
        cons: ['连廊增加造价', '体量组合需仔细推敲'],
        comparison: { landUse: '中', cost: '中', privacy: '高', flexibility: '中高' }
      }
    }
  ].slice(0, 3);
}

async function listState(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!role) throw bad('PROJECT_NOT_FOUND', '项目不存在或无权访问');
  }
  const brief = await designBrief.getBriefState(userId, projectId);
  const currentVersionId = brief.currentVersion ? Number(brief.currentVersion.id) : null;
  const [rows] = useRbac
    ? await db.query(`SELECT * FROM kbit_directions WHERE project_id = ? ORDER BY FIELD(status, 'approved', 'proposed', 'rejected', 'archived'), id ASC`, [projectId])
    : await db.query(`SELECT * FROM kbit_directions WHERE user_id = ? AND project_id = ? ORDER BY FIELD(status, 'approved', 'proposed', 'rejected', 'archived'), id ASC`, [userId, projectId]);
  const directions = rows.map(mapDirection);
  const approved = directions.find((item) => item.status === 'approved') || null;
  const g2Valid = Boolean(approved && currentVersionId && approved.briefVersionId === currentVersionId);
  return {
    directions,
    g2: {
      approved: g2Valid,
      directionId: approved ? approved.id : null,
      briefVersionId: approved ? approved.briefVersionId : null,
      currentBriefVersionId: currentVersionId,
      g1Approved: Boolean(brief.currentVersion && brief.currentVersion.status === 'confirmed')
    }
  };
}

async function generateDirections(userId, projectId, { force = false } = {}) {
  const useRbac = flags.isEnabled('RBAC');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(projectId));
    if (!['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '只有项目 owner/editor 可以生成方向');
  }
  const { version } = await currentBriefVersion(userId, projectId);
  const [existing] = useRbac
    ? await db.query("SELECT id, brief_version_id FROM kbit_directions WHERE project_id = ? AND status IN ('proposed','approved')", [projectId])
    : await db.query("SELECT id, brief_version_id FROM kbit_directions WHERE user_id = ? AND project_id = ? AND status IN ('proposed','approved')", [userId, projectId]);
  const sameVersion = existing.filter((row) => Number(row.brief_version_id) === Number(version.id));
  if (!force && existing.length > 0 && sameVersion.length === existing.length) {
    return listState(userId, projectId);
  }

  const candidates = buildCandidates(version, version.content?.fields || {});
  if (existing.length > 0) {
    await db.query(
      useRbac
        ? "UPDATE kbit_directions SET status = 'archived', decided_by = ?, decided_at = NOW() WHERE project_id = ? AND status IN ('proposed','approved')"
        : "UPDATE kbit_directions SET status = 'archived', decided_by = ?, decided_at = NOW() WHERE user_id = ? AND project_id = ? AND status IN ('proposed','approved')",
      useRbac ? [userId, projectId] : [userId, userId, projectId]
    );
    await staleService.markProjectTasksStale(userId, projectId, 'directions_regenerated');
  }
  for (const candidate of candidates) {
    const [insert] = await db.query(
      'INSERT INTO kbit_directions (user_id, project_id, brief_version_id, title, summary, payload_json, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId, projectId, version.id, candidate.title, candidate.summary, JSON.stringify(candidate.payload), 'proposed']
    );
    await audit(userId, projectId, 'direction.generated', insert.insertId, `生成方向候选：${candidate.title}`, { briefVersionId: Number(version.id), styleKey: candidate.payload.styleKey });
  }
  return listState(userId, projectId);
}

async function loadDirection(userId, directionId, requireWrite = false) {
  const useRbac = flags.isEnabled('RBAC');
  const [rows] = useRbac
    ? await db.query('SELECT * FROM kbit_directions WHERE id = ? LIMIT 1', [directionId])
    : await db.query('SELECT * FROM kbit_directions WHERE id = ? AND user_id = ? LIMIT 1', [directionId, userId]);
  if (!rows[0]) throw bad('NOT_FOUND', '方向不存在或无权访问');
  if (useRbac) {
    const role = await rbac.getRole(userId, Number(rows[0].project_id));
    if (!role) throw bad('NOT_FOUND', '方向不存在或无权访问');
    if (requireWrite && !['owner', 'editor'].includes(role)) throw bad('RBAC_FORBIDDEN', '无权修改该方向');
  }
  return rows[0];
}

async function selectDirection(userId, directionId, { comment = '' } = {}) {
  const useRbac = flags.isEnabled('RBAC');
  const direction = await loadDirection(userId, directionId, true);
  const { version } = await currentBriefVersion(userId, direction.project_id);
  if (Number(direction.brief_version_id) !== Number(version.id)) {
    throw bad('VERSION_CONFLICT', '该方向基于旧版 Brief，请按最新 Brief 重新生成方向');
  }
  if (direction.status === 'rejected') throw bad('VERSION_CONFLICT', '已否决的方向不可选定，请选择其他候选或重新生成');

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [ratified] = useRbac
      ? await conn.query("SELECT * FROM kbit_directions WHERE project_id = ? AND status = 'approved' AND id <> ? FOR UPDATE", [direction.project_id, direction.id])
      : await conn.query("SELECT * FROM kbit_directions WHERE user_id = ? AND project_id = ? AND status = 'approved' AND id <> ? FOR UPDATE", [userId, direction.project_id, direction.id]);
    if (direction.status === 'approved' && ratified.length === 0) {
      await conn.rollback();
      return listState(userId, direction.project_id);
    }
    if (ratified.length > 0) {
      await conn.query(
        useRbac
          ? "UPDATE kbit_directions SET status = 'archived', decided_by = ?, decided_at = NOW(), superseded_by = ? WHERE project_id = ? AND status = 'approved' AND id <> ?"
          : "UPDATE kbit_directions SET status = 'archived', decided_by = ?, decided_at = NOW(), superseded_by = ? WHERE user_id = ? AND project_id = ? AND status = 'approved' AND id <> ?",
        useRbac ? [userId, direction.id, direction.project_id, direction.id] : [userId, direction.id, userId, direction.project_id, direction.id]
      );
    }
    await conn.query("UPDATE kbit_directions SET status = 'approved', decided_by = ?, decided_at = NOW(), superseded_by = NULL WHERE id = ?", [userId, direction.id]);
    const [review] = await conn.query(
      "INSERT INTO kbit_reviews (user_id, project_id, gate, target_type, target_id, target_version, status, comment, reviewer, decided_at) VALUES (?, ?, 'g2', 'direction', ?, ?, 'approved', ?, ?, NOW())",
      [userId, direction.project_id, direction.id, version.version, String(comment || '').slice(0, 2000), userId]
    );
    await audit(userId, direction.project_id, 'direction.selected_g2', direction.id, `G2 选定方向：${direction.title}`, { reviewId: Number(review.insertId), briefVersionId: Number(version.id), superseded: ratified.map(label) }, conn);
    await conn.commit();
    if (ratified.length > 0) await staleService.markProjectTasksStale(direction.user_id || userId, direction.project_id, 'direction_reselected');
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return listState(userId, direction.project_id);
}

async function rejectDirection(userId, directionId) {
  const direction = await loadDirection(userId, directionId, true);
  if (direction.status === 'approved') throw bad('VERSION_CONFLICT', '已选定的方向不可直接否决，请改选其他方向');
  if (direction.status !== 'proposed') throw bad('VERSION_CONFLICT', '只有候选方向可以否决');
  await db.query("UPDATE kbit_directions SET status = 'rejected', decided_by = ?, decided_at = NOW() WHERE id = ?", [userId, direction.id]);
  await audit(userId, direction.project_id, 'direction.rejected', direction.id, `否决方向：${direction.title}`);
  return listState(userId, direction.project_id);
}

async function archiveDirection(userId, directionId) {
  const direction = await loadDirection(userId, directionId, true);
  if (direction.status === 'approved') throw bad('VERSION_CONFLICT', '已选定方向请通过改选其他方向归档');
  await db.query("UPDATE kbit_directions SET status = 'archived', decided_by = ?, decided_at = NOW() WHERE id = ?", [userId, direction.id]);
  await audit(userId, direction.project_id, 'direction.archived', direction.id, `归档方向：${direction.title}`);
  return listState(userId, direction.project_id);
}

async function isG2Approved(userId, projectId) {
  const useRbac = flags.isEnabled('RBAC');
  const brief = await designBrief.getBriefState(userId, projectId);
  if (!brief.currentVersion || brief.currentVersion.status !== 'confirmed') return false;
  const [rows] = useRbac
    ? await db.query("SELECT id FROM kbit_directions WHERE project_id = ? AND status = 'approved' AND brief_version_id = ? LIMIT 1", [projectId, brief.currentVersion.id])
    : await db.query("SELECT id FROM kbit_directions WHERE user_id = ? AND project_id = ? AND status = 'approved' AND brief_version_id = ? LIMIT 1", [userId, projectId, brief.currentVersion.id]);
  return rows.length > 0;
}

async function assertG2(userId, projectId) {
  const approved = await isG2Approved(userId, projectId);
  if (!approved) {
    throw bad('GATE_PENDING', '方向尚未确认（G2）：请先在项目页选定一个方向', { gate: 'g2', projectId: Number(projectId) });
  }
}

module.exports = {
  listState,
  generateDirections,
  selectDirection,
  rejectDirection,
  archiveDirection,
  isG2Approved,
  assertG2
};
