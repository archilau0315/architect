# 调试日志

## 2026-12-24｜上线缺失的上传资产路由（消除 /api/upload/asset 404）

- 模块：`/www/wwwroot/api.kbitai.com.cn/routes/upload.js`（线上）
- 变更简述：
  1. 排查后确认**不是要新写代码**：本地 `backend/routes/upload.js` 早已有 `POST /asset` 与 `GET /assets/:filename`（P1-B 可复用资产上传，写入持久子目录 `uploads/video-assets`），线上是旧版 50 行文件，缺这一段
  2. diff 确认线上无任何独有内容，本地仅多 `ASSET_DIR` + 两条路由 → 直接上传本地版本（93 行）
  3. `node --check` 通过后落盘、`chown www:www`、`pm2 restart kbitai-api`
- 验证：
  | 项 | 结果 |
  |---|---|
  | `POST /api/upload/asset` 空 body | 400（路由存在，报 missing data） |
  | 真实上传 1×1 PNG | 200，返回 `https://api.kbitai.com.cn/api/upload/assets/…png` |
  | 反读该地址 | 200，70 字节 |
  | 测试文件 | 已删除 |
  | pm2 | online，147.5MB，重启 4s |
  | 日志 | 仅剩重启前的历史 404 记录，新请求不再产生 |
- 备注：
  1. 资产目录 `uploads/video-assets` 属主 root:root，而 pm2 进程以 root 运行，写入正常；若日后改为 www 用户运行需同步改属主。
  2. 前端上传策略无需改动：构建版先走 `/asset`，现在会一次成功，不再有 404 噪音。
  3. 本地与线上 `routes/upload.js` 现已一致。
