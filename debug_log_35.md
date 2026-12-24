# 调试日志

## 2026-12-24｜线上出图链路打通：Agnes 切国内域名 apihub.agnes-ai.cn

- 模块：`backend/services/agnesService.js`、`backend/services/mediaService.js`、`config/models.registry.ts`、线上 `.env`
- 背景：服务器到 `apihub.agnes-ai.com` 不通，线上从未成功落盘过生成图

### 关键发现

逐个域名实测后发现**`.cn` 域名在服务器上可达**，`.com` 系全部不通：

| 域名 | 服务器结果 |
|---|---|
| `apihub.agnes-ai.com` | 000 |
| `api.agnes-ai.com` | 000 |
| `agnes-ai.com` | 000 |
| `apihub.agnesai.com` / `api.agnesai.com` | 000 |
| **`apihub.agnes-ai.cn`** | **401 / 200（可达）** |

用线上原有 Key 打 `https://apihub.agnes-ai.cn/v1/models` 返回 200，14 个模型；
用户新给的 `sk-O6ej...` 在 .cn 上返回 401（无效），故继续用 `.env` 里原有的 Key。

### 模型差异（必须改）

`.cn` 的模型清单里**没有 `agnes-image-2.5-flash`**：

- 有：`agnes-image-2.1-flash`、`agnes-image-2.0-flash`、`agnes-video-2.5`、`agnes-video-2.5-flash`、`agnes-video-3.0-preview`、`agnes-2.5-flash`、`agnes-3.0-flash`、`agnes-3.0-pro`、`agnes-2.5-pro-alpha/theta`
- 无：`agnes-image-2.5-flash`

### 变更

1. 线上 `.env`：`AGNES_BASE_URL=https://apihub.agnes-ai.cn/v1`、新增 `AGNES_IMAGE_MODEL=agnes-image-2.1-flash`
2. `agnesService.js` / `mediaService.js`：默认出图模型改为 `agnes-image-2.1-flash`
3. `models.registry.ts`：`Mage-Image` 的 model 改为 2.1，`sizes` 同步为画幅档（`auto/1:1/4:3/3:4/16:9/9:16`），与新 UI 一致
4. 前端重新构建并部署：`index-DF84kPsF.js` + `StudioApp-Cv7OtBdF.js`（包内已确认是 `agnes-image-2.1-flash`）

### 验证

| 项 | 结果 |
|---|---|
| `GET /v1/models` | 200，14 个模型 |
| `POST /v1/images/generations`（1024x1024） | 200，返回 `url` + `b64_json` |
| 任意比例（1536x864） | 200，输出 1312x736，比例 1.7826 → P2 的 freeSize 逻辑在 .cn 同样成立 |
| 图片 CDN 下载 | `platform-outputs.agnes-ai.space` 200，1.01MB（不需要 AGNES_ASSET_BASE 中转） |
| `/agnesapi` | 400 `video_id is required`（路径存在，视频状态查询可用） |
| `/v1/videos/{id}` | 400 `task_not_exist`（路径存在） |
| pm2 | online，pid 366104 |
| 线上首页 | 新 index.html 引用已生效 |

- 备注：
  1. 旧的 `agnes-image-2.5-flash` 矩阵条目保留（`.com` 环境仍可用），只是不再是默认
  2. `AGNES_ASSET_BASE` 保持为空，图片域名本身可达
  3. 回滚：`/tmp/kb_env_20261224143520.bak`、`/tmp/kb_agnes_*.js`、`/tmp/kb_media_*.js`

### 追加：图生图实测 + jimp v1 的 crop/resize 兼容

线上走 `agnesService.generateImage` 真实图生图（16:9 底图 + `size=1536x864`）：

| 项 | 结果 |
|---|---|
| 耗时 | 9.8s（首次 12.1s） |
| 返回 | `https://platform-outputs.agnes-ai.space/images/i2i/task_xxx/output.png` |
| 回源下载 | 299,180 字节，200 |
| 输出尺寸 | 1538×863，比例 1.7822，误差 0.25% |
| 归一后 | 1534×863，误差 **0.014%** |

过程中发现并修掉一个会直接炸掉线上比例归一的坑：**jimp v1 的 `crop()` / `resize()` 只接受对象参数**，传 `(x,y,w,h)` 会被 zod 校验拦下并抛出 `Expected object, received number`。

- `sizing.js` 新增 `JIMP_V1` 判定与 `cropCompat` / `resizeCompat`：v1 传对象、v0 传数字，两者都正常
- `fitBase64ToRatio` 的裁切、`redraw.js` 的框选裁剪与贴回缩放全部改走这两个兼容函数
- 线上验证：`1538x863` 对 16:9 → `applied=true, to=1534x863, 误差 0.014%`；`1538x863` 对 4:3（偏差 33%）→ `applied=false, skipped=TOO_FAR`
- 顺带确认：v1 实例只有 `getBuffer`（无 `getBufferAsync`），`sizing.js` 原有的 fallback 分支正好覆盖
- pm2 重启后 online（pid 368946）

