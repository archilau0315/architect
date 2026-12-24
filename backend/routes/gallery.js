/**
 * 作品（云端生成图）列表
 * 只读扫描 uploads/studio，按时间倒序返回，供「作品」页在应用内翻看与下载
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const { requireStudioUser } = require('../services/studioAuth');

const router = express.Router();
const STUDIO_DIR = path.join(__dirname, '../uploads/studio');
const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

function readImages(limit) {
  if (!fs.existsSync(STUDIO_DIR)) return [];
  const list = [];
  for (const name of fs.readdirSync(STUDIO_DIR)) {
    if (!IMAGE_EXT.test(name)) continue;
    try {
      const stat = fs.statSync(path.join(STUDIO_DIR, name));
      if (!stat.isFile()) continue;
      list.push({ name, size: stat.size, mtime: stat.mtimeMs });
    } catch {
      /* 单个文件读不到就跳过 */
    }
  }
  list.sort((a, b) => b.mtime - a.mtime);
  return list.slice(0, limit);
}

// GET /api/gallery/images?limit=120
router.get('/images', requireStudioUser, (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 120, 1), 400);
    const host = `https://${req.get('host')}`;
    const images = readImages(limit).map((item) => ({
      url: `${host}/api/upload/studio/${encodeURIComponent(item.name)}`,
      name: item.name,
      size: item.size,
      mtime: item.mtime,
      // 文件名形如 <jobId>-1.png，便于前端按任务聚合
      jobId: item.name.replace(/-\d+\.\w+$/, '')
    }));
    res.json({ success: true, total: images.length, images });
  } catch (err) {
    res.status(500).json({ error: { code: 'GALLERY_FAILED', message: err.message } });
  }
});

module.exports = router;
