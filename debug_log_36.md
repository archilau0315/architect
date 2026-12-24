# 调试日志

## 2026-12-24｜修复"点发送后一直转圈"：任务轮询被 304 卡死

- 模块：`src/studio/api/studioClient.ts`、`backend/providers/catalog.js`
- 现象：用户点发送后卡片一直转圈，但后端任务其实已经成功

### 定位过程

查 `kbit_jobs` 与 Nginx 访问日志，事实链如下：

| 时间 | 事实 |
|---|---|
| 15:00:31 | `POST /api/upload/asset` 200（底图上传成功） |
| 15:01:13 | `POST /api/jobs` 200（任务创建） |
| 15:01:19 | `GET /api/upload/assets/xxx.jpeg`，UA = `Go-http-client/1.1`（上游来抓参考图） |
| 15:01:28 | 任务 `succeeded`，progress 100（DB 心跳时间） |
| 15:01:24 / 28 / 33 | 前端轮询 `GET /api/jobs/{id}` → **全部 304** |
| 15:01:34 | 前端建立 SSE `GET /api/jobs/{id}/stream` → 200 |

进一步实测：

- `GET /api/jobs/{id}` 直接调用返回 200，`status=succeeded`、`output.images[0].url` 正确
- 图片地址 `https://api.kbitai.com.cn/api/upload/studio/3e92b890-...-1.png` → 200，1,038,413 字节，PNG 1024×1024
- SSE 端点 `curl` 后立刻返回 `event: done` + 完整 output，`X-Accel-Buffering: no` 也已设置
- 后端无异常日志

**结论：后端、SSE、接口、图片全部正常；卡在前端轮询兜底。**

### 根因

`studioClient.request()` 用 `if (!response.ok) throw` 判错，而 **HTTP 304 的 `response.ok` 是 `false`**。
浏览器对 `GET /api/jobs/{id}` 发条件请求后收到 304，`request()` 直接抛错，`waitJob` 的 `catch` 又静默吞掉，于是每 5 秒轮询一次、每次都"失败"、永远不结束 —— 形成无限转圈。

SSE 正常时本不该轮询兜底，但用户那次 SSE 连接建立较晚（15:01:34），在这之前完全依赖轮询，于是卡住。

### 变更

1. `studioClient.ts` 的 `fetch` 增加 `cache: 'no-store'`，彻底关掉条件请求，轮询永远拿完整 200
2. `providers/catalog.js` 里图片模型顺序调整为 `2.1` 在前（`.cn` 官方在售版本），`2.5` 保留可用

### 验证

- 前端重新构建：`index-DnAEGvf7.js`，已覆盖上线
- pm2 online（pid 372529），首页 200
- 顺带确认：用户那张底图是 1:1，所以输出 1024×1024 是正确行为（比例探测 `ratioOf` 返回 1），不是 bug
