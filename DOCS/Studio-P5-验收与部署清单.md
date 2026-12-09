# Studio P5 验收与部署清单 / Acceptance & Deployment Checklist

> 适用：本地开发 / 单机部署。当前不做云端多租户。
> Scope: local development / single-machine deployment. No cloud multi-tenant setup yet.

---

## 1. 上线前必须改的配置 / Must change before go-live

| 配置 | 开发值 | 上线值 | 说明 |
|---|---|---|---|
| `DEV_NO_AUTH` | `true` | **删除或 false** | 免登录只用于开发 |
| `IMPORT_ROOTS` | 空（所有盘） | 限定目录，如 `D:\projects;E:\media` | 限制可读范围 |
| `ALLOW_ANY_PATH` | `true` | **删除** | 为 true 时允许所有盘；否则只允许项目目录 |
| `ALLOW_LOCAL_FS` | 未设置 | 按需 | 生产环境默认关闭本地目录功能 |
| `STUDIO_PUBLIC_BASE` | `http://localhost:3001` | 实际访问地址 | 交付物/图片链接 |
| `AGNES_ENABLED` / Key | 按需 | 按需 | 平台试用模型 |
| `OPENROUTER_API_KEY` | 开发兜底 | **删除或换正式 Key** | 免费额度有限 |
| `NODE_ENV` | 未设置 | `production` | 影响缓存与错误输出 |

检查命令 / Check:

```powershell
Select-String -Path backend\.env -Pattern "DEV_NO_AUTH|IMPORT_ROOTS|STUDIO_PUBLIC_BASE|OPENROUTER_API_KEY"
```

---

## 2. 数据库迁移 / Migrations

按顺序执行（均可重复执行）：

```sql
source database/studio_p0.sql
source database/key_usage.sql
source database/job_reliability.sql
source database/knowledge.sql
source database/knowledge_import.sql
source database/p2_agents_briefs.sql
source database/p3_deliverables.sql
source database/p4_projects.sql
source database/p5_project_site.sql
```

迁移前备份 / Backup first:

```powershell
mysqldump -u <user> -p <db> > backup_before_p5.sql
```

核对表 / Verify tables:

```sql
SHOW TABLES LIKE 'kbit_%';
```

---

## 3. 安全检查 / Security checklist

- [ ] `DEV_NO_AUTH` 已关闭
- [ ] `ALLOW_ANY_PATH` 已删除（或 `IMPORT_ROOTS` 已收紧）
- [ ] 生产环境本地目录功能默认关闭（`ALLOW_LOCAL_FS` 未开）
- [ ] 目录浏览 / 系统文件夹选择仅本机可用（远程返回 403）
- [ ] API Key 只在 `kbit_user_api_keys`（加密），不写日志
- [ ] `.env` 未提交（`.gitignore` 已包含）
- [ ] 反向代理只暴露 80/443，3000/3001 不对公网
- [ ] 上传目录 `backend/uploads` 只允许静态读取，不执行脚本
- [ ] 管理员密码、数据库密码已更换为强密码

---

## 4. 验收步骤 / Acceptance steps

1. 启动：双击 `启动.bat`，等待后端 3001、前端 3000。
2. 冒烟：`node tools/studio-smoke.mjs`（见下）。
3. 项目：新建项目（选建筑模板）→ 上传现状地形图 → 填设计条件。
4. 知识：项目内「从目录导入资料」→ 列表出现资料与片段。
5. 任务：新建任务单 → 拆解（模板 8 项）→ 执行首项 → 待审核。
6. 交付：任务项点「PPTX」→ 交付物页出现文件，可下载。
7. 用量：用量页能看到 Key 的请求数 / Token。
8. 退出：`停止.bat`，端口释放。

验收通过标准：以上 8 步无报错；重启后数据仍在。

最近一次记录：[Studio-P5-验收记录-2026-12-09.md](Studio-P5-验收记录-2026-12-09.md)（8/8 通过）

---

## 5. 冒烟脚本 / Smoke script

```powershell
node tools/studio-smoke.mjs
# 或指定地址 / 令牌
$env:STUDIO_BASE="http://127.0.0.1:3001"; $env:STUDIO_TOKEN="dev-local"; node tools/studio-smoke.mjs
```

脚本只做只读检查，不创建数据。

---

## 6. 回滚 / Rollback

1. `停止.bat`
2. 恢复数据库备份
3. 回退代码到上一个 tag / commit
4. 重启并跑冒烟脚本
