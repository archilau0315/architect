# 调试日志

## 2026-12-24｜线上出图链路：排查中转可行性 + 代码侧就位（待填中转地址）

- 模块：`backend/services/agnesService.js`、`backend/.env.example`
- 现象：线上服务器到 `apihub.agnes-ai.com` 与 `platform-outputs.agnes-ai.space` 均不可达（curl 返回 `000`），线上生图必然 502，`uploads/studio` 一直为空

### 排查结论

| 方案 | 结果 |
|---|---|
| 用 wellai.cc 中转 | **不可行**。`POST https://wellai.cc/v1/images/generations` 传 `agnes-image-2.5-flash` 返回 404 `The model does not exist`；它只转 Gemini / DeepSeek / Seedance 系 |
| 在服务器上做 Nginx 反代 | **不可行**。反代链路是「服务器 → apihub」，服务器本身出不了海，加反代依旧原地超时 |
| 出口 IP | 47.93.210.248（北京阿里云），非海外出口 |

中转必须放在一台**能访问 apihub 的机器**上，且要同时覆盖两个域名：
1. `apihub.agnes-ai.com` → 出图 / 对话 / 视频创建（`/v1/*`）
2. `apihub.agnes-ai.com/agnesapi` → 视频状态查询（不在 `/v1` 下，容易被漏）
3. `platform-outputs.agnes-ai.space` → 生成结果图片 CDN（服务端要回源下载再加水印，不通则拿不到图）

### 代码改动（已上线，不改变现有行为）

1. `agnesService.js` 新增 `AGNES_ASSET_BASE`：配置后，回源下载图片时把 `https://platform-outputs.agnes-ai.space` 前缀替换为中转前缀；留空则原样
2. `AGNES_BASE_URL` 原本就支持配置，指向中转即可，`API_ORIGIN`（`/agnesapi`）会跟着变
3. `.env.example` 补两段说明，写清中转要覆盖 `/v1/*`、`/agnesapi`、图片 CDN 三处

### 验证

| 项 | 结果 |
|---|---|
| `node --check agnesService.js` | OK |
| 模块加载（带 `AGNES_ASSET_BASE` / `AGNES_BASE_URL`） | OK，`BASE_URL` 正确取到覆盖值 |
| 线上落盘 | 已覆盖，语法检查通过 |
| 线上当前配置 | `AGNES_ENABLED=true`、`AGNES_BASE_URL=https://apihub.agnes-ai.com/v1`、无 `AGNES_ASSET_BASE` |

- 待办：拿到用户提供的中转地址后，填 `.env` 两项 → `sudo pm2 restart kbitai-api` → 三级验证（连通性 / 真实出图 / 图片回源加水印）
- 回滚：`/tmp/kb_agnesService_20261224142726.js`
