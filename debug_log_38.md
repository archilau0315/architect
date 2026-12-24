# 调试日志

## 2026-12-24｜作品页支持删除云端生成图

- 模块：`backend/routes/gallery.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/GalleryScreen.tsx`
- 需求：作品页里的图要能删除

### 后端

`routes/gallery.js` 新增 `DELETE /api/gallery/images/:name`：

- 走 `requireStudioUser` 鉴权，未登录 401
- 文件名白名单校验 `^[A-Za-z0-9._-]+$` + 图片扩展名 + `startsWith(STUDIO_DIR)` 双重校验，挡住 `../` 路径穿越
- 文件不存在返回 404，删除成功返回 `{ success: true, name }`

### 前端

- `studioClient.ts` 新增 `deleteGalleryImage(name)`
- `GalleryScreen.tsx`：每张图右下角增加垃圾桶按钮（悬停变红），点击弹确认框「确定删除这张图？删除后无法恢复。」
- 删除成功后本地列表即时移除，无需整页刷新；失败通过顶部状态条提示

### 验证（线上真实文件）

| 项 | 结果 |
|---|---|
| 造一个测试文件后调用 DELETE | `{"success":true,"name":"gallery-delete-test-1.png"}` |
| 文件是否真删 | 已删除 |
| 路径穿越 `..%2F..%2F.env` | 400 |
| 未登录 DELETE | 401 |
| 删除后作品列表 | 仍正常返回原图 1 张 |
| pm2 | online（pid 375167） |
| 前端 | `index-Dd5Z7Uht.js` 已上线 |

- 备注：
  1. 删除后画布上引用同一张图的卡片会加载失败，属预期（用户主动删）
  2. 备份：`/tmp/kb_gallery_20261224153425.js`
