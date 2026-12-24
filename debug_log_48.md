# 调试日志

## 2026-12-24｜经典版视频工作台整体退役：删 6 张表 + 卸合并路由

- 模块：生产数据库、`backend/server.js`
- 备份：`database/legacy/video_tables_backup_20261224.sql`（14.8 KB，含结构与全部数据）

### 一、清理前的判断依据

| 检查 | 结果 |
|---|---|
| 表数据量 | projects 1 行、scenes 6 行、scene_assets/tasks/assets/export_jobs 均 0 行 |
| 接口状态 | `/api/ph8/video-{projects,tasks,assets}` 已于 2026-12-24 返回 410 `VIDEO_RETIRED` |
| Nginx 实际调用 | 18 次 ph8/video 请求全部来自服务器自身 curl 探测且均 410；www 站 0 次 |
| 前端引用 | `src/` 内 `/api/video` 零命中 |
| Studio 依赖 | Studio 视频走 `kbit_jobs`，`jobRunner` 只把 video_merge 当本地任务类型，不写这几张表 |

结论：数据是测试残留，接口已下线，前端零引用。属于可安全清理的死数据。

### 二、改动

1. **备份**：导出 6 张表的 `SHOW CREATE TABLE` 与全部数据为可回滚 SQL，存 `database/legacy/`
2. **删表**：`kbit_video_scene_assets`、`kbit_video_export_jobs`、`kbit_video_tasks`、`kbit_video_assets`、`kbit_video_scenes`、`kbit_video_projects` 全部 DROP，库内已无含 video 的表
3. **卸路由**：`server.js` 里 `app.use('/api/video-merge', require('./routes/videoMerge'))` 改为统一返回 410 `VIDEO_RETIRED`，与 ph8 视频接口口径一致

### 三、过程中发现并解决

删表后首次重启报错：

```
[DB] Query error: Table 'kbitai0302.kbit_video_export_jobs' doesn't exist
[videoExportJob] 恢复任务失败: ...
```

原因是 `routes/videoMerge` 挂载时会加载 `videoExportJobService`，其后台上电时执行“恢复未完成任务”。把合并路由改成 410 后不再 require 该服务。

清空 error.log 后重启验证：只剩一行 `[Tavily] API Key 未配置`，**不再出现表不存在错误**。

### 四、验证

| 项 | 结果 |
|---|---|
| pm2 | online，pid 397320，内存 148 MB |
| 启动错误 | 清空后仅 Tavily 提示，无表错误 |
| `/api/video-merge` | 410 |
| `/api/ph8/video-projects` | 410 |
| `/api/providers` | 401（未登录，正常） |

### 五、遗留（未动，待确认）

- `backend/routes/videoProjects.js`、`videoTasks.js`、`videoAssets.js` 三个路由文件与 `services/video*` 十余个服务文件仍在仓库，但已无挂载入口，属死代码
- `database/` 下 video 相关建表 SQL 保留未动
- 经典版自测脚本 `scripts/selftest_video_workbench.js` 依赖已下线接口，现不可用
