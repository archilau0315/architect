# 调试日志

## 2026-12-24｜作品页按用户隔离（新图落 <userId>/ 子目录，删除只作用于自己）

- 模块：`backend/services/studioAssets.js`、`backend/services/airun/executors/{image,redraw,video}.js`、`backend/routes/gallery.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/GalleryScreen.tsx`
- 需求：作品页是全局的——任何登录用户都能看到、并删除别人的图

### 落盘按用户分目录

`studioAssets` 三个写入口（`saveBuffer` / `saveBase64` / `saveText`）新增可选第三参数 `userId`：

- 有 userId → `uploads/studio/<userId>/文件名`
- 无 userId → 仍落根目录（老调用方兼容）
- 返回地址带子路径：`https://api.kbitai.com.cn/api/upload/studio/13/xxx.png`

`airun` 三个执行器改为传 `job.user_id`：出图 `image.js`、局部重绘 `redraw.js`、视频 `video.js`。

### 列表只给自己的

`GET /api/gallery/images` 按 `req.studioUser.userId` 扫 `uploads/studio/<userId>`；根目录早期无归属文件作为 `legacy` 一并返回（前端标「历史」），保证老图不丢。

### 删除只作用于自己

`POST /api/gallery/delete`，body `{ name }`：

- 只在自己目录 `<userId>/<name>` 与根目录 `<name>` 两处查找，找到就删，找不到 404
- 天然无法触碰别人的目录；`..`、`/`、`\`、非图片扩展名一律 400

### 踩到的坑

起初用 `DELETE /api/gallery/images?rel=<userId>/<name>` 传相对路径，服务端收到的 rel 始终过不了格式校验（实测长度比预期多 5 个字符，`includes('/')` 也为 false），导致带子目录的删除一律 BAD_NAME/NOT_FOUND。改为**只传文件名、服务端自己拼目录**后彻底绕开该问题，逻辑也更简单。

### 验证（线上，真实 userId=13）

| 场景 | 结果 |
|---|---|
| 列表 | 出现 `13/iso-self-1.png`，不含 `99/`（他人目录） |
| 删自己的 `iso-self-1.png` | `{"success":true}` |
| 删他人目录同名文件 | `NOT_FOUND`，且对方文件仍在（不会越权） |
| 删根目录历史文件 | `{"success":true}` |
| 路径穿越 `../.env` | 400 |
| 首页 / 新前端 | 200 / `index-Du8EqYYI.js` |
| pm2 | online |

- 备注：
  1. 历史文件（根目录）没有归属信息，仍对所有登录用户可见可删，属一次性遗留；新图全部按用户隔离
  2. 列表响应多返回 `owner` 字段（当前 userId），便于排查
  3. 备份：`/tmp/kb_sa_*.js`、`/tmp/kb_gal_*.js`
