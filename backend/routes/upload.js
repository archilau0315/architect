const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const UPLOAD_DIR = path.join(__dirname, '../uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// P1-B 可复用资产目录：独立子目录，不参与下方临时文件清理，避免资产 1 小时后被删
const ASSET_DIR = path.join(UPLOAD_DIR, 'video-assets');
if (!fs.existsSync(ASSET_DIR)) fs.mkdirSync(ASSET_DIR, { recursive: true });

// 定期清理超过1小时的临时文件（只删除文件，不删除目录）
setInterval(() => {
  const now = Date.now();
  try {
    fs.readdirSync(UPLOAD_DIR).forEach(f => {
      const fp = path.join(UPLOAD_DIR, f);
      try {
        const stat = fs.statSync(fp);
        // 只处理文件，跳过目录
        if (stat.isFile() && now - stat.mtimeMs > 3600000) {
          fs.unlinkSync(fp);
        }
      } catch (err) {
        // 忽略单个文件删除错误
      }
    });
  } catch (err) {
    // 忽略目录读取错误
  }
}, 600000);

// POST /api/upload/image  body: { data: "data:image/png;base64,..." }
router.post('/image', (req, res) => {
  try {
    const { data } = req.body;
    if (!data) return res.status(400).json({ error: 'missing data' });

    const match = data.match(/^data:(image\/\w+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: 'invalid base64 image' });

    const ext = match[1].split('/')[1];
    const filename = `${uuidv4()}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), Buffer.from(match[2], 'base64'));

    const host = `https://${req.get('host')}`;
    res.json({ url: `${host}/api/upload/files/${filename}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/upload/files/:filename
router.get('/files/:filename', (req, res) => {
  const fp = path.join(UPLOAD_DIR, path.basename(req.params.filename));
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.sendFile(fp);
});

// POST /api/upload/asset  body: { data: "data:image/png;base64,..." }
// P1-B：可复用资产上传，写入持久目录，返回可直接作为 storage_ref 的地址
router.post('/asset', (req, res) => {
  try {
    const { data } = req.body || {};
    if (!data) return res.status(400).json({ error: 'missing data' });

    const match = String(data).match(/^data:(image\/\w+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: 'invalid base64 image' });

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 10 * 1024 * 1024) return res.status(413).json({ error: 'image too large' });

    const ext = match[1].split('/')[1];
    const filename = `${uuidv4()}.${ext}`;
    fs.writeFileSync(path.join(ASSET_DIR, filename), buffer);

    const host = `https://${req.get('host')}`;
    res.json({ url: `${host}/api/upload/assets/${filename}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/upload/assets/:filename
router.get('/assets/:filename', (req, res) => {
  const fp = path.join(ASSET_DIR, path.basename(req.params.filename));
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.sendFile(fp);
});

module.exports = router;
