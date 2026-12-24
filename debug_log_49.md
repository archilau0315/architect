# 调试日志

## 2026-12-24｜清理经典版视频死代码 20 个文件

- 模块：`backend/routes/`、`backend/services/`、`backend/scripts/`
- 前提：上一轮已删 6 张视频表，并把 `/api/video-merge` 改为 410

### 一、清理范围

删除 20 个文件，全部属于经典版视频工作台链路：

| 类别 | 文件 |
|---|---|
| 路由（4） | videoProjects.js、videoTasks.js、videoAssets.js、videoMerge.js |
| 数据层（4） | videoProjectService.js、videoSceneService.js、videoTaskService.js、videoAssetService.js |
| 辅助（2） | videoDirectorService.js、videoWorkbenchUtils.js |
| 导出（8） | videoExportJobService.js、videoExportMonitor.js、videoExportBgm.js、videoExportSubtitle.js、videoExportCover.js、videoExportEdge.js、videoExportEdgeTemplate.js、videoExportSpec.js |
| 计费（1） | ph8VideoBillingService.js |
| 脚本（1） | selftest_video_workbench.js |

### 二、保留的 4 个活文件

| 文件 | 为什么留 |
|---|---|
| `videoService.js` | Studio 出视频用（被 `routes/media.js`、`routes/studioApi.js` 引用） |
| `videoConcat.js` | Studio 的 video_merge 任务由 `airun/executors/local.js` 调它拼接 |
| `videoCapabilities.js` | `routes/ph8.js` 仍在用的视频参数校验 |
| `videoPricing.js` | `ph8BillingService`、`ph8ResponseBillingService` 依赖它算价 |

### 三、连带改动

`routes/ph8.js` 里摘掉视频计费分支：

- 删除 `ph8VideoBillingService` 的 require
- 视频 POST / GET 两段计费调用改为直接 `return`，保留“视频请求不进入通用 JSON 记账”的语义

原因：`ph8VideoBillingService` 依赖已删的 `videoTaskService`，若只删文件不改这里，`ph8.js` 加载即失败，整个后端起不来。

`videoConcat.js` 顶部注释里提到已删的导出中心，同步改写。

### 四、验证

| 项 | 结果 |
|---|---|
| 全量语法检查 | `routes/` + `services/` 递归 `node --check`：0 失败 |
| 残留引用 | 全仓 grep 已删模块名：仅剩 2 处注释，已一并修掉 |
| 前端引用 | `src/` 内 `video-projects`、`video-tasks`、`video-assets`、`video-merge` 零命中 |
| 服务器清理 | `routes/` 已无 video 文件；`services/` 只剩 4 个活文件 |
| 启动验证 | pm2 online，清空 error.log 后重启只剩一行 Tavily 未配置提示，无表错误、无 require 失败 |
| 接口 | `/api/providers` 401（未登录）、`/api/video-merge` 410 |

### 五、备注

- Studio 视频链路未受影响：出视频走 `agnesService`，拼接走 `videoConcat`，任务记账走 `kbit_jobs`
- `database/` 下 video 相关建表 SQL 保留未动，作为历史结构参考
