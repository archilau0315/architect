/**
 * 交付物：把任务项文本产物转成 PPTX / HTML 文件
 */
const db = require('../db');
const deliveryService = require('./deliveryService');
const jobRunner = require('./jobRunner');
const { chooseProvider } = require('./modelPicker');
const path = require('path');
const fs = require('fs');
const { buildPptx, buildHtmlFile } = require('./studioExport');
const { STUDIO_DIR } = require('./studioAssets');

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

function parseSlides(text) {
  const raw = String(text || '').replace(/```json|```/gi, '').trim();
  const objectStart = raw.indexOf('{');
  const objectEnd = raw.lastIndexOf('}');
  const arrayStart = raw.indexOf('[');
  const arrayEnd = raw.lastIndexOf(']');

  let data = null;
  try {
    if (objectStart >= 0 && objectEnd > objectStart) data = JSON.parse(raw.slice(objectStart, objectEnd + 1));
    else if (arrayStart >= 0 && arrayEnd > arrayStart) data = JSON.parse(raw.slice(arrayStart, arrayEnd + 1));
  } catch {
    return null;
  }

  const list = Array.isArray(data) ? data : Array.isArray(data?.slides) ? data.slides : [];
  const slides = list
    .map((slide) => ({
      title: String(slide?.title || '').trim().slice(0, 80),
      bullets: Array.isArray(slide?.bullets)
        ? slide.bullets.map((bullet) => String(bullet).trim().slice(0, 90)).filter(Boolean).slice(0, 4)
        : []
    }))
    .filter((slide) => slide.title)
    .slice(0, 12);

  return slides.length >= 3 ? slides : null;
}

async function aiSlides(userId, text, title, projectId = null) {
  const target = await chooseProvider(userId);
  if (!target) return null;

  const jobId = await jobRunner.createJob({
    userId,
    type: 'chat',
    providerKey: target.providerKey,
    model: target.model,
    input: {
      projectId: projectId || null,
      jsonMode: true,
      temperature: 0.4,
      maxTokens: 2000,
      messages: [
        { role: 'system', content: '你是提案版式设计师，擅长把段落整理成幻灯片，页数不限，按内容需要组织。只输出 JSON。' },
        {
          role: 'user',
          content: [
            `标题：${title}`,
            '要求：每页 {"title":"...","bullets":["...","..."]}，每页 2–4 条要点，每条不超过 40 字；第一页为封面，bullets 可为空。',
            '只输出 {"slides":[...]}，不要解释。',
            `内容：\n${String(text).slice(0, 6000)}`
          ].join('\n')
        }
      ]
    }
  });

  const job = await waitJob(jobId, 60000);
  if (!job || job.status !== 'succeeded') return null;
  const output = parseJson(job.output_json, {});
  return parseSlides(output.text);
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

async function createFromItem(userId, itemId, type, payload = {}) {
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
  let text = String(output?.text || '').trim();
  if (!text && item.job_id) {
    const job = await jobRunner.getJob(item.job_id);
    if (job && job.status === 'succeeded') {
      const jobOutput = parseJson(job.output_json, {});
      text = String(jobOutput.text || '').trim();
      if (text) {
        await db.query("UPDATE kbit_brief_items SET status = 'review', output_json = ? WHERE id = ?", [JSON.stringify({ text }), itemId]);
      }
    }
  }

  const title = `${rows[0].brief_title} · ${item.title}`.slice(0, 120);

  let slides = null;
  let slidesSource = 'rule';
  if (type === 'pptx') {
    try {
      let deliverableProjectId = null;
      if (item.brief_id) {
        const [projectRows] = await db.query('SELECT project_id FROM kbit_briefs WHERE id = ? LIMIT 1', [item.brief_id]);
        deliverableProjectId = projectRows[0]?.project_id || null;
      }
      slides = await aiSlides(userId, text, item.title, deliverableProjectId);
    } catch (err) {
      console.warn('[Deliverables] AI 分页失败，回落规则切分:', err.message);
    }
    if (slides) slidesSource = 'ai';
    else slides = textToSlides(text, item.title);
  }

  if (type === 'pptx' && item.brief_id) {
    try {
      const [extraItems] = await db.query(
        "SELECT title, output_json FROM kbit_brief_items WHERE brief_id = ? AND user_id = ? AND id <> ? AND kind IN ('storyboard', 'budget') AND status IN ('review', 'done') ORDER BY seq",
        [item.brief_id, userId, itemId]
      );
      extraItems.forEach((extra) => {
        const extraText = parseJson(extra.output_json, {}).text || '';
        if (extraText) slides = [...slides, ...textToSlides(extraText, extra.title)];
      });
    } catch {
      /* 补充章节读取失败不影响 PPTX */
    }
  }

  const input = type === 'pptx'
    ? { title, slides }
    : { title, content: textToHtml(text, item.title) };

  const filename = `deliverable-${itemId}-${Date.now()}.${type === 'pptx' ? 'pptx' : 'html'}`;
  let fileUrl = null;

  if (type === 'pptx') {
    let imagePath = null;
    let images = [];
    let videos = [];
    if (item.brief_id) {
      const [briefRows] = await db.query('SELECT project_id FROM kbit_briefs WHERE id = ?', [item.brief_id]);
      const projectId = briefRows[0]?.project_id;
      if (projectId) {
        const candidate = path.join(STUDIO_DIR, `site-${projectId}.png`);
        if (fs.existsSync(candidate)) imagePath = candidate;
        try {
          const [mediaRows] = await db.query('SELECT url, operation FROM kbit_project_media WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT 12', [userId, projectId]);
          const files = mediaRows.map((row) => ({
            operation: row.operation,
            file: path.join(STUDIO_DIR, path.basename(String(row.url).split('?')[0])),
            local: /\.(mp4|webm|mov)$/i.test(String(row.url))
          })).filter((entry) => fs.existsSync(entry.file));
          images = files.filter((entry) => !entry.local && entry.operation !== 'video').slice(0, 6).map((entry) => entry.file);
          videos = files.filter((entry) => entry.local && entry.operation === 'video').slice(0, 4).map((entry) => entry.file);
        } catch {
          images = [];
          videos = [];
        }
      }
    }
    const built = await buildPptx({ title, slides, filename, imagePath, images, videos });
    fileUrl = built.url;
  } else {
    const html = payload.content || (/<html[\s>]/i.test(text) ? text : (input.content || textToHtml(text, item.title)));
    const built = buildHtmlFile({ title, html, filename });
    fileUrl = built.url;
  }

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

  // B-08：追加交付版本草稿与来源 manifest（不覆盖旧版）
  try {
    let projectId = null;
    if (item.brief_id) {
      const [projectRows] = await db.query('SELECT project_id FROM kbit_briefs WHERE id = ? LIMIT 1', [item.brief_id]);
      projectId = projectRows[0]?.project_id || null;
    }
    if (projectId) {
      await deliveryService.recordDeliverableVersion(
        { id: Number(insert.insertId), user_id: userId, brief_id: item.brief_id, item_id: itemId, title, type, file_url: fileUrl, version },
        projectId
      );
    }
  } catch (err) {
    console.warn('[Deliverables] 交付版本记录失败（留待迁移/重试）:', err.message);
  }

  return { id: Number(insert.insertId), title, type, fileUrl, version, slidesSource };
}

async function list(userId) {
  const [rows] = await db.query(
    `SELECT d.id, d.item_id, d.title, d.type, d.file_url, d.version, d.review_status, d.created_at,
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
    itemId: Number(row.item_id) || null,
    type: row.type,
    fileUrl: row.file_url,
    version: Number(row.version) || 1,
    reviewStatus: row.review_status,
    createdAt: row.created_at
  }));
}

async function updateReview(userId, id, reviewStatus) {
  if (!['none', 'passed', 'rejected'].includes(reviewStatus)) {
    throw Object.assign(new Error('审核状态不合法'), { code: 'INVALID_REVIEW' });
  }
  const [result] = await db.query(
    'UPDATE kbit_deliverables SET review_status = ? WHERE id = ? AND user_id = ?',
    [reviewStatus, id, userId]
  );
  if (result.affectedRows === 0) {
    throw Object.assign(new Error('交付物不存在或无权访问'), { code: 'DELIVERABLE_NOT_FOUND' });
  }
}

module.exports = { createFromItem, list, updateReview };
