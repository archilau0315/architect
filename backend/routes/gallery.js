/**
 * 作品（云端生成图）列表
 * 按用户隔离：新图落 uploads/studio/<userId>/，只列自己的；
 * 根目录下的历史文件（无归属）作为 legacy 一起展示，仍可删除。
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const { requireStudioUser } = require('../services/studioAuth');

const router = express.Router();
const STUDIO_DIR = path.join(__dirname, '../uploads/studio');
const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

/** 读一个目录里的图片，rel 为相对 uploads/studio 的路径 */
function readImages(dir, prefix, legacy) {
  if (!fs.existsSync(dir)) return [];
  const list = [];
  for (const name of fs.readdirSync(dir)) {
    if (!IMAGE_EXT.test(name)) continue;
    try {
      const stat = fs.statSync(path.join(dir, name));
      if (!stat.isFile()) continue;
      list.push({
        rel: prefix ? `${prefix}/${name}` : name,
        name,
        size: stat.size,
        mtime: stat.mtimeMs,
        legacy,
        jobId: name.replace(/\.[^.]+$/, '').replace(/-\d+$/, '').replace(/-redraw$/, '')
      });
    } catch {
      /* 单个文件读不到就跳过 */
    }
  }
  return list;
}

// GET /api/gallery/images?limit=120
router.get('/images', requireStudioUser, (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 120, 1), 400);
    const userId = String(req.studioUser.userId || '');
    const host = `https://${req.get('host')}`;

    // 自己的目录 + 根目录历史文件
    const own = userId ? readImages(path.join(STUDIO_DIR, userId), userId, false) : [];
    const legacy = readImages(STUDIO_DIR, '', true);

    const images = [...own, ...legacy]
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit)
      .map((item) => ({
        ...item,
        url: `${host}/api/upload/studio/${item.rel.split('/').map(encodeURIComponent).join('/')}`
      }));

    res.json({ success: true, total: images.length, owner: userId, images });
  } catch (err) {
    res.status(500).json({ error: { code: 'GALLERY_FAILED', message: err.message } });
  }
});

// POST /api/gallery/delete  body: { rel: "userId/name" 或 "name" }
router.post('/delete', requireStudioUser, (req, res) => {
  const name = String((req.body && req.body.name) || '').trim();
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..') || !IMAGE_EXT.test(name)) {
    return res.status(400).json({ error: { code: 'BAD_NAME', message: '文件名不合法' } });
  }

  // 只在自己目录与根目录（历史文件）里找同名文件，天然碰不到别人的目录
  const userId = String(req.studioUser.userId || '');
  const target = [path.join(STUDIO_DIR, userId, name), path.join(STUDIO_DIR, name)].find((item) =>
    fs.existsSync(item)
  );
  if (!target) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: '文件不存在' } });
  }

  try {
    fs.unlinkSync(target);
    res.json({ success: true, name });
  } catch (err) {
    res.status(500).json({ error: { code: 'DELETE_FAILED', message: err.message } });
  }
});

module.exports = router;
