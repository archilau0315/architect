# 调试日志

## 2026-12-24｜视频流程真实出片验证（第 1 条）

- 模块：生产服务器 `/www/wwwroot/api.kbitai.com.cn`（只读探查 + 两次真实任务）、`backend/services/videoConcat.js`
- 未改任何代码；验证产生的测试任务与测试文件已清理

### 一、验证方法

在生产服务器上用 `sudo node` 直接调用 `jobRunner.createJob`（与 HTTP `/api/jobs` 同一个执行器），跑两次真实任务：

1. **模型生成视频**：`type=video`，`providerKey=agnes`，`model=agnes-video-2.5-flash`
2. **FFmpeg 合并成片**：`type=video_merge`，两段公网可访问的 2 秒测试片段

### 二、结果

| 环节 | 结果 | 证据 |
|---|---|---|
| FFmpeg 可用性 | **通过** | `/www/server/ffmpeg/ffmpeg-6.1/ffmpeg -version` → 6.1-static（宝塔目录，代码 `BIN_CANDIDATES` 已覆盖该路径，PATH 里没有但不需要） |
| 模型生成视频 | **失败（非代码问题）** | 任务正常创建并执行，30 秒内返回 `AGNES_VIDEO_QUEUE_FULL`：免费视频排队已满，请稍后重试 |
| 合并成片 | **通过** | 2 段 × 2 秒 → `status=succeeded`，`seconds=4`、`segments=2`，产物 `https://api.kbitai.com.cn/api/upload/studio/ae752d83-….mp4`，HTTP 200、`video/mp4`、962 KB |
| 产物落盘与访问 | **通过** | 成片 URL 直接可取，nginx 静态代理正常 |

### 三、关键发现

1. **`kbit_user_api_keys` = 0 行**：生产上一个 Studio 用的 BYOK Key 都没配，付费视频模型无从兜底。
2. **`kbit_jobs` 里此前没有任何 `video` / `video_merge` 记录**：本次是这套链路第一次被真实执行。
3. `kbit_users` 17 个；`SUPPORTED_TYPES` 含 `video`、`video_merge`，任务类型注册无误。
4. 服务器运维现状：`/www/wwwroot/api.kbitai.com.cn` 属主 `www`，SSH 用户不可写，`.env` 为 600；需 `sudo -n`（免密可用）才能读写。当前用户 `pm2 list` 为空，但 3001 端口在监听。
5. 经典版遗留数据表仍在库中：`kbit_video_projects` / `kbit_video_scenes` / `kbit_video_tasks` / `kbit_video_assets` / `kbit_video_export_jobs`——与 Studio 的 `kbit_jobs` 是两套并行结构。

### 四、结论

视频流程的**后半段（拼接成片、落盘、访问）已验证可用**；**前半段（模型生成视频）被平台免费额度卡住**——排队满时链路会给出明确错误码，不是静默失败，用户能看到原因。

要真正稳定出片，只有两条路：等免费队列（不可控）或配一个付费视频 Key。

### 五、清理

- 两条测试任务记录已删除（`d0da7071-…`、`ae752d83-…`）
- 测试片段目录 `public/tmp-probe` 与合并产物 mp4 已删除
- 服务器 `/tmp` 与本地 `.tmp-*` 探针脚本已删除
