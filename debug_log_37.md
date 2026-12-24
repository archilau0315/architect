# 调试日志

## 2026-12-24｜新增「作品」页：应用内查看云端生成图

- 模块：`backend/routes/gallery.js`（新建）、`backend/server.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/GalleryScreen.tsx`（新建）、`src/studio/StudioApp.tsx`
- 背景：云端生成的图落在 `uploads/studio`，此前只有画布卡片能看，卡片删掉或画布未保存就找不回来

### 后端

- 新建 `routes/gallery.js`（约 50 行）：`GET /api/gallery/images?limit=120`
  - 只读扫描 `backend/uploads/studio`，按修改时间倒序，`limit` 上限 400
  - 返回 `url`（带 host 的绝对地址）、`name`、`size`、`mtime`、`jobId`（由文件名 `<jobId>-N.png` 反推）
  - 走 `requireStudioUser` 鉴权，未登录返回 401
  - 单文件异常跳过，不影响整体列表
- `server.js` 挂载：`app.use('/api/gallery', require('./routes/gallery'))`

### 前端

- `studioClient.ts` 新增 `GalleryImage` 类型与 `fetchGalleryImages(limit)`
- 新建 `screens/GalleryScreen.tsx`（约 100 行）：
  - 响应式网格（2/3/4/5 列），`loading="lazy"`，悬停轻微放大
  - 点击打开已有 `ImageLightbox` 灯箱（可左右切换、可继续用局部重绘）
  - 每张图带下载按钮、时间与文件大小
  - 空态提示「还没有生成过图片」，右上角可刷新
- `StudioApp.tsx`：`view` 增加 `'gallery'`，侧边栏新增「作品 / Gallery」入口（图片图标），页面标题同步

### 验证

| 项 | 结果 |
|---|---|
| `GET /api/gallery/images`（无登录） | 401 `UNAUTHORIZED` |
| 带登录态 `limit=5` | `{"success":true,"total":1,...}`，返回 `3e92b890-...-1.png`，1,038,413 字节 |
| 线上目录 | `uploads/studio` 下 1 个文件，与接口一致 |
| pm2 | online（pid 374529） |
| 前端 | `index-DaKWLu0V.js` 已上线，首页 200 |

- 备注：
  1. 列表为全站共享（`uploads/studio` 目前没有按用户分目录），后续要多用户隔离需在落盘时按 userId 建子目录
  2. 回滚：`/tmp/kb_server_20261224153118.js`，前端重新上传上一版 dist 即可
