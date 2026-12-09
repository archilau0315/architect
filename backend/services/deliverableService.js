/**
 * 交付物：把任务项文本产物转成 PPTX / HTML 文件
 */
const db = require('../db');
const jobRunner = require('./jobRunner');

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 文本 → 幻灯片：封面 + 按行分组的要点页 */
function textToSlides(text, title) {
  const lines = String(text || '')
    .split('\n')
    .map((line) => line.replace(/^[#*\-\d.\s]+/, '').trim())
    .filter((line) => line.length > 0);

  const slides = [{ title: title.slice(0, 60), bullets: [] }];
  const body = lines.filter((line) => line !== title);

  for (let i = 0; i < body.length && slides.length < 12; i += 4) {
    const group = body.slice(i, i + 4).map((line) => line.slice(0, 80));
    const heading = group[0].length <= 28 ? group[0] : `要点 ${slides.length}`;
    slides.push({
      title: heading,
      bullets: group.filter((line) => line !== heading).slice(0, 3)
    });
  }

  if (slides.length === 1) {
    slides.push({ title: '要点', bullets: ['（该任务没有足够文本，建议先执行生成内容）'] });
  }
  return slides;
}

function textToHtml(text, title) {
  const paragraphs = String(text || '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const body = paragraphs.length
    ? paragraphs.map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`).join('\n')
    : '<p>（暂无内容）</p>';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>${escapeHtml(title)}</title>
<style>
  body{margin:0;background:#0e0f11;color:#e9ecef;font-family:Inter,"Noto Sans SC",sans-serif;line-height:1.75}
  main{max-width:760px;margin:0 auto;padding:64px 24px}
  h1{font-size:32px;line-height:1.3;margin:0 0 24px;letter-spacing:-0.02em}
  p{font-size:16px;color:#b4bac1;margin:0 0 16px}
</style>
</head>
<body><main><h1>${escapeHtml(title)}</h1>${body}</main></body>
</html>`;
}

async function waitJob(jobId, timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const job = await jobRunner.getJob(jobId);
    if (job && (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled')) return job;
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  return null;
}

async function createFromItem(userId, itemId, type) {
  if (!['pptx', 'html'].includes(type)) {
    throw Object.assign(new Error('仅支持 pptx 或 html'), { code: 'INVALID_TYPE' });
  }

  const [rows] = await db.query(
    `SELECT i.*, b.title AS brief_title
       FROM kbit_brief_items i
       JOIN kbit_briefs b ON b.id = i.brief_id
      WHERE i.id = ? AND i.user_id = ? LIMIT 1`,
    [itemId, userId]
  );
  if (rows.length === 0) throw Object.assign(new Error('任务项不存在或无权访问'), { code: 'ITEM_NOT_FOUND' });

  const item = rows[0];
  const output = parseJson(item.output_json, {});
  const text = String(output?.text || '').trim();
  if (!text) throw Object.assign(new Error('该任务项还没有文本产物，先执行生成'), { code: 'NO_OUTPUT' });

  const title = `${rows[0].brief_title} · ${item.title}`.slice(0, 120);
  const input = type === 'pptx'
    ? { title, slides: textToSlides(text, item.title) }
    : { title, content: textToHtml(text, item.title) };

  const jobId = await jobRunner.createJob({
    userId,
    type,
    providerKey: 'local',
    model: 'local',
    input
  });

  const job = await waitJob(jobId, 30000);
  if (!job || job.status !== 'succeeded') {
    throw Object.assign(new Error(job?.error_message || '文件生成失败'), { code: 'GENERATE_FAILED' });
  }

  const result = parseJson(job.output_json, {});
  const fileUrl = Array.isArray(result.files) && result.files[0]?.url ? result.files[0].url : null;
  if (!fileUrl) throw Object.assign(new Error('生成结果缺少文件地址'), { code: 'NO_FILE' });

  const [countRows] = await db.query(
    'SELECT COUNT(*) AS count FROM kbit_deliverables WHERE user_id = ? AND item_id = ? AND type = ?',
    [userId, itemId, type]
  );
  const version = Number(countRows[0]?.count || 0) + 1;

  const [insert] = await db.query(
    `INSERT INTO kbit_deliverables (user_id, brief_id, item_id, title, type, file_url, version)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, item.brief_id, itemId, title, type, fileUrl, version]
  );

  return { id: Number(insert.insertId), title, type, fileUrl, version };
}

async function list(userId) {
  const [rows] = await db.query(
    `SELECT d.id, d.title, d.type, d.file_url, d.version, d.review_status, d.created_at,
            b.title AS brief_title
       FROM kbit_deliverables d
       LEFT JOIN kbit_briefs b ON b.id = d.brief_id
      WHERE d.user_id = ?
      ORDER BY d.created_at DESC
      LIMIT 100`,
    [userId]
  );

  return rows.map((row) => ({
    id: Number(row.id),
    title: row.title,
    briefTitle: row.brief_title || null,
    type: row.type,
    fileUrl: row.file_url,
    version: Number(row.version) || 1,
    reviewStatus: row.review_status,
    createdAt: row.created_at
  }));
}

module.exports = { createFromItem, list };
