# 调试日志

## 2026-11-30｜Agnes 学习试用通道（图片）

- 模块：`backend/services/agnesService.js`、`backend/services/trialQuotaService.js`、`backend/routes/agnes.js`、`backend/server.js`、`database/agnes_trial.sql`
- 变更：新增 Agnes 图片试用接口 `/api/agnes/images/generations` 和状态接口 `/api/agnes/status`；新增每日额度表 `kbit_trial_quotas`；试用调用写入 `trial_image` 用量，费用 0；功能开关 `AGNES_ENABLED` 默认关闭。
- 验证：Agnes 图片实测成功（约 11.2 秒，返回 URL）；参数校验通过；无登录返回 401；伪造 session 因本地数据库未启动返回 503。
- 备注：本地 MySQL 未启动，额度与完整路由联调待服务器环境；`server.js` 本地启动受原有缺失依赖 `jimp` 影响，与本次改动无关；视频通道因 `503 video_queue_full` 暂不接入。

## 2026-11-30｜本地环境修复与 T1 端到端联调

- 模块：`database/schema.sql`、`database/agnes_trial.sql`、本地 MySQL（WSL2 Ubuntu-22.04）
- 变更：
  - `kbit_usage_logs.feature` 枚举新增 `trial_image`、`trial_video`，同步更新 `schema.sql` 与 Agnes 迁移脚本，避免试用用量写入被截断。
  - 本地库补执行 `database/add_nickname_email_to_usage.sql`（`user_nickname`、`user_email`）。
- 验证：
  - Windows 侧 `127.0.0.1:3306` 可连，`.env` 账号连通，15 张表。
  - `/api/agnes/status` 200；首张图片 200（约 11 秒）；额度耗尽后 429；`kbit_trial_quotas.image_count` 正确累加。
  - `kbit_usage_logs` 已写入 `feature=trial_image`、`channel_id=agnes`、`points_cost=0`、`status=success`。
  - `jimp` 依赖确认可加载。
- 备注：WSL2 无前台进程会自动关机导致 MySQL 停止，已注册 Windows 登录自启任务 `KbitMySQLKeepAlive`（`conhost --headless` 拉起 `wsl ... sleep infinity`）常驻。本地库缺 `monitoring_logs`、`system_metrics` 两张监控表，仅产生告警日志，不影响业务。

## 2026-11-30｜魔法学校取消每日额度限制

- 模块：`backend/services/trialQuotaService.js`、`backend/.env.example`、`DOCS/视频功能升级改造计划.md`
- 变更：`AGNES_TRIAL_DAILY_IMAGES` / `AGNES_TRIAL_DAILY_VIDEO_SECONDS` 改为 `0 = 不限额度`（默认 0）；不限额度时只累加 `kbit_trial_quotas` 用量用于统计，不再做上限校验；状态接口返回 `imageUnlimited: true`、`imageLimit: null`。需要收紧时把环境变量改成正数即可恢复每日上限。
- 验证：`/api/agnes/status` 返回 `imageUnlimited=true`；连续两次生图均 200（此前超额会 429），`image_count` 正常累加。
- 备注：不限额度后仍受上游免费 Key 的 RPM 限制，触发 429 时按既有 `AGNES_RATE_LIMITED` 提示退避重试。
