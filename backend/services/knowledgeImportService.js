/**
 * 本地目录导入（开发阶段）
 *
 * 约束：
 * - 只读白名单目录（IMPORT_ROOTS，默认 E:\media）；
 * - 图片不复制，登记原路径 + 关联笔记说明；
 * - 增量导入：按 path + size + mtime 跳过未变化文件；
 * - 单次最多处理 limit 个新文件，避免一次跑完 2GB。
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const knowledge = require('./knowledgeService');
const { allowedRoots, assertAllowed } = require('./pathPolicy');
const flags = require('./featureFlags');
const sourceGrants = require('./sourceGrantService');

const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.json', '.csv', '.html', '.htm']);
const DOC_EXT = new Set(['.pdf', '.docx']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const IMAGE_IMPORT_LIMIT = 60;
const IGNORE_DIRS = new Set(['.obsidian', '.git', 'node_modules', '_system', '.trash', '$RECYCLE.BIN', 'System Volume Information']);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DEPTH = 12;

function walk(dir, depth = 0, out = []) {
  if (depth > MAX_DEPTH) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walk(full, depth + 1, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function extractImageLinks(text) {
  const links = new Set();
  const wiki = /!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
  const markdown = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = wiki.exec(text)) !== null) links.add(match[1].trim());
  while ((match = markdown.exec(text)) !== null) links.add(match[1].trim());
  return Array.from(links).filter((item) => !/^https?:/i.test(item));
}

async function readManifest(userId, filePath) {
  const [rows] = await db.query(
    'SELECT size_bytes, mtime_ms, source_id, status FROM kbit_knowledge_import_files WHERE user_id = ? AND path = ? LIMIT 1',
    [userId, filePath]
  );
  return rows[0] || null;
}

async function upsertManifest(userId, filePath, kind, size, mtime, sourceId, status, error = null) {
  await db.query(
    `INSERT INTO kbit_knowledge_import_files (user_id, path, kind, size_bytes, mtime_ms, source_id, status, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       size_bytes = VALUES(size_bytes), mtime_ms = VALUES(mtime_ms),
       source_id = VALUES(source_id), status = VALUES(status), error = VALUES(error)`,
    [userId, filePath, kind, size, mtime, sourceId, status, error ? String(error).slice(0, 500) : null]
  );
}

async function upsertAsset(userId, sourceId, assetPath, caption) {
  const stat = fs.statSync(assetPath);
  const ext = path.extname(assetPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
  await db.query(
    `INSERT INTO kbit_knowledge_assets (user_id, source_id, path, name, mime, size_bytes, caption)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE caption = VALUES(caption), source_id = VALUES(source_id)`,
    [userId, sourceId, assetPath, path.basename(assetPath), mime, stat.size, caption ? String(caption).slice(0, 500) : null]
  );
}

/**
 * 执行一次导入。
 * onProgress({processed,total,imported,skipped,failed,imagesLinked,remaining,current})
 */
async function ensureImageSource(userId, projectId, base, grantId = null) {
  const name = `图片 · ${path.basename(base) || '目录'}`.slice(0, 200);
  const [rows] = await db.query(
    "SELECT id FROM kbit_knowledge_sources WHERE user_id = ? AND (project_id <=> ?) AND name = ? AND kind = 'images' LIMIT 1",
    [userId, projectId, name]
  );
  if (rows[0]) {
    if (grantId) await db.query('UPDATE kbit_knowledge_sources SET grant_id = COALESCE(grant_id, ?) WHERE id = ?', [grantId, rows[0].id]);
    return rows[0].id;
  }
  const [result] = await db.query(
    "INSERT INTO kbit_knowledge_sources (user_id, project_id, grant_id, name, kind, mime, size_bytes, status, chunk_count) VALUES (?, ?, ?, ?, 'images', 'image/jpeg', 0, 'ready', 0)",
    [userId, projectId, grantId || null, name]
  );
  return result.insertId;
}
async function runImport({ userId, projectId = null, root, limit = 300, onProgress }) {
  const base = assertAllowed(root);
  let grantId = null;
  let excludes = [];
  if (flags.isEnabled('SOURCE_GRANTS')) {
    const grant = await sourceGrants.requireActiveGrant(userId, projectId, base);
    grantId = grant.id;
    excludes = Array.isArray(grant.excludes) ? grant.excludes : [];
  }
  const files = walk(base);
  const total = files.length;
  let processed = 0;
  let imported = 0;
  let skipped = 0;
  let failed = 0;
  let imagesLinked = 0;
  let assetsFound = 0;
  let imagesImported = 0;

  for (const file of files) {
    if (excludes.length > 0) {
      const relative = path.relative(base, file).replace(/\\/g, '/');
      const excluded = excludes.some((pattern) => {
        const p = String(pattern || '').replace(/\\/g, '/').replace(/\/+$/, '');
        return p && (relative === p || relative.startsWith(`${p}/`) || relative.includes(p));
      });
      if (excluded) {
        skipped += 1;
        continue;
      }
    }
    const ext = path.extname(file).toLowerCase();
    const isText = TEXT_EXT.has(ext);
    const isDoc = DOC_EXT.has(ext);
    const isImage = IMAGE_EXT.has(ext);
    if (!isText && !isDoc && !isImage) {
      skipped += 1;
      continue;
    }

    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      skipped += 1;
      continue;
    }

    // 独立图片：登记为资产（每个目录最多 60 张，不切块）
    if (isImage) {
      assetsFound += 1;
      if (imagesImported >= IMAGE_IMPORT_LIMIT) {
        skipped += 1;
        continue;
      }
      const imageManifest = await readManifest(userId, file);
      const imageUnchanged = imageManifest && imageManifest.size_bytes === stat.size && imageManifest.mtime_ms === Math.round(stat.mtimeMs) && imageManifest.status === 'imported' && imageManifest.kind === 'image';
      if (imageUnchanged) {
        skipped += 1;
        continue;
      }
      try {
        const sourceId = await ensureImageSource(userId, projectId, base, grantId);
        await upsertAsset(userId, sourceId, file, path.basename(file, ext));
        await upsertManifest(userId, file, 'image', stat.size, Math.round(stat.mtimeMs), sourceId, 'imported');
        imagesImported += 1;
        imported += 1;
      } catch (err) {
        failed += 1;
      }
      continue;
    }

    const manifest = await readManifest(userId, file);
    const unchanged = manifest && manifest.size_bytes === stat.size && manifest.mtime_ms === Math.round(stat.mtimeMs) && manifest.status === 'imported';

    if (unchanged) {
      skipped += 1;
      continue;
    }

    if (processed >= limit) break;
    processed += 1;

    try {
      if (isText || isDoc) {
        if (stat.size > MAX_FILE_BYTES) {
          await upsertManifest(userId, file, 'file', stat.size, Math.round(stat.mtimeMs), null, 'failed', '文件超过 10MB');
          failed += 1;
        } else {
          let result;
          if (isDoc) {
            result = await knowledge.ingestFile({
              userId,
              projectId,
              grantId,
              buffer: fs.readFileSync(file),
              filename: path.basename(file),
              mime: ext === '.pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            });
          } else {
            result = await knowledge.ingestText({
              userId,
              projectId,
              grantId,
              name: path.relative(base, file) || path.basename(file),
              kind: ext === '.md' || ext === '.markdown' ? 'note' : 'file',
              mime: ext === '.md' ? 'text/markdown' : 'text/plain',
              content: fs.readFileSync(file, 'utf8')
            });
          }

          const sourceId = result.id;
          await upsertManifest(userId, file, 'file', stat.size, Math.round(stat.mtimeMs), sourceId, 'imported');
          imported += 1;

          // 笔记里引用的图片 → 资产（引用原路径，说明取笔记名）
          if (isText && (ext === '.md' || ext === '.markdown')) {
            const text = fs.readFileSync(file, 'utf8');
            const caption = path.basename(file, ext);
            for (const link of extractImageLinks(text)) {
              let candidate;
              try {
                candidate = path.resolve(path.dirname(file), decodeURIComponent(link));
              } catch {
                candidate = path.resolve(path.dirname(file), link);
              }
              if (!candidate.startsWith(base)) continue;
              if (!fs.existsSync(candidate) || !IMAGE_EXT.has(path.extname(candidate).toLowerCase())) continue;
              await upsertAsset(userId, sourceId, candidate, caption);
              imagesLinked += 1;
            }
          }
        }
      }

      if (onProgress && processed % 5 === 0) {
        onProgress({
          processed,
          total,
          imported,
          skipped,
          failed,
          imagesLinked,
          remaining: Math.max(0, total - skipped - imported - failed),
          current: path.relative(base, file)
        });
      }
    } catch (err) {
      failed += 1;
      try {
        await upsertManifest(userId, file, 'file', stat.size, Math.round(stat.mtimeMs), null, 'failed', err.message);
      } catch {
        /* 忽略清单写入失败 */
      }
    }
  }

  return {
    root: base,
    total,
    processed,
    imported,
    skipped,
    failed,
    imagesLinked,
    assetsFound,
    imagesImported,
    remaining: Math.max(0, total - processed - skipped - failed)
  };
}

module.exports = { runImport, allowedRoots, assertAllowed };
