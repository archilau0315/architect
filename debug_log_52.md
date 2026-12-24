# 调试日志

## 2026-12-24｜清理第二组无用文件 + 补入缺失源码 + 忽略本地运行数据

### 一、已删除

| 文件 | 大小 | 依据 |
|---|---|---|
| `backend/.tmp-e2e.cjs`、`.tmp-e2e2.cjs` | 4.1 KB | 12-09 的临时联调脚本，无引用 |
| `backend/.tmp-final3.cjs`、`.tmp-o2.cjs`、`.tmp-three.cjs`、`.tmp-sitefin.cjs` | 5.5 KB | 12-10 的临时检查脚本，无引用 |
| `backend/.tmp-pool.cjs`、`.tmp-runall.cjs`、`.tmp-schema.cjs` | 2.1 KB | 12-15/12-16 的临时脚本，无引用 |
| `output/watermark-removal/*`（2 张） | 6.1 MB | 12-24 水印关闭验证时的测试产物 |
| `output/watermark-removal-2/*`（2 张） | 3.2 MB | 同上；`长津湖` 关键字全库无引用 |

合计释放约 **9.3 MB**，`output/` 空目录一并移除。

### 二、新增 .gitignore 规则

```gitignore
# 本地运行数据：用户上传与生成结果，体积大，不入库
backend/uploads/

# 本地临时脚本与测试产物
backend/.tmp-*
/output/
```

`backend/uploads/` 实测 137 个文件、110.1 MB，全是运行期产物，此前一直以未跟踪状态躺在工作区。加规则后 `git status` 不再列出。

### 三、补入一个"写了但没入库"的必需文件

`backend/services/keyAlertNotifier.js`（4.4 KB，12-09 创建）**被 `backend/services/keyUsageService.js` L9 直接 require**，属于 Key 用量告警的邮件/Webhook 投递实现，之前一直未跟踪。

本次纳入版本库，否则换机拉代码后 `keyUsageService` 会因缺模块直接启动失败。已确认文件内无明文密钥，通道均读环境变量 `KEY_ALERT_EMAIL` / `KEY_ALERT_WEBHOOK_URL`，未配置时静默跳过。

### 四、保留未动

| 项 | 原因 |
|---|---|
| `design/`（57 个文件 7.3 MB） | `visual-rules.md` + 各界面截图，属设计素材，非产物 |
| `components/UnifiedInput.tsx` 改动 | 字号令牌迁移（`text-[11px]` → `kb-fs-11`）未提交，归入字号收尾任务 |
| `本项目重大改版要求：.txt` | 用户需求备忘，不入库也不删 |

### 四·补、`pnpm-workspace.yaml` 已删除

用户确认后删除根目录 `pnpm-workspace.yaml`（1 行，内容仅为 `allowBuilds: esbuild` 的占位提示）。该文件与 `pnpm-lock.yaml` 同属 pnpm 一次性尝试的残留，删除后不影响 `npm run dev` / `npm run build`。

### 五、验证

- `git status`：9 个临时脚本与 `output/` 已消失，`backend/uploads/` 不再出现
- 本次未改动任何业务代码，无需 `tsc` 复验、无需重新构建
- 备注：删除项均为未跟踪文件，不会产生删除记录；提交只含 `.gitignore` 与 `keyAlertNotifier.js`
