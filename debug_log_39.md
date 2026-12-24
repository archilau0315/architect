# 调试日志

## 2026-12-24｜按需求默认关闭水印（生图与视频都不加印）

- 模块：`backend/config/watermark.js`（新建）、`backend/services/agnesService.js`、`backend/services/imageWatermarkService.js`、`backend/routes/watermark.js`
- 需求：本应用由用户自备 API Key，生图、视频都不需要加水印（此前要求的「水印浅淡」被该需求取代）

### 开关

新建 `config/watermark.js`：

```js
function isWatermarkEnabled() {
  const value = String(process.env.WATERMARK_ENABLED || '').toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}
```

- **默认关闭**（`.env` 不配即无水印），将来需要恢复加印只需设 `WATERMARK_ENABLED=1`

### 三处拦截

| 位置 | 处理 |
|---|---|
| `agnesService.watermarkBase64` | 开关关闭时原样返回 base64，不加载 Logo、不做合成 |
| `imageWatermarkService.addWatermarkToBuffer` | 开关关闭时原样返回 Buffer（ph8 兼容接口） |
| `routes/watermark.js` 的 `/image`、`/video`、`/video/upload` | 开关关闭时直接返回原地址 + `skipped: true`，不调用 ffmpeg |

同时把 Logo 参数保留为可调：宽度占比默认 10%（`WATERMARK_WIDTH_RATIO`）、不透明度默认 35%（`WATERMARK_OPACITY`），并改用逐像素改 alpha（`fadeAlpha`）替代 `logo.opacity()` / `opacitySource`，避开 jimp v0/v1 的 API 差异。

### 验证（线上）

| 项 | 结果 |
|---|---|
| `isWatermarkEnabled()` | `false` |
| `agnesService.watermarkBase64` | 输入 1,038,413B → 输出 1,038,413B，MD5 完全一致 |
| `imageWatermarkService.addWatermarkToBuffer` | 原样返回 true |
| `POST /api/watermark/image` | `{"success":true,"skipped":true,...}` |
| `POST /api/watermark/video` | `{"success":true,"skipped":true,...}` |
| pm2 | online（pid 378656） |

- 备注：
  1. 图片水印路由的开关判断放在 URL 白名单校验**之前**，否则历史白名单会把合法地址误判成 400（部署时实测复现）
  2. 前端未改动，无需重新构建
  3. 备份：`/tmp/kb_agnes_*.js`、`/tmp/kb_iws_*.js`、`/tmp/kb_wmroute_*.js`
