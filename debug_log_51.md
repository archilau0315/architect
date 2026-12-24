# 调试日志

## 2026-12-24｜确认包管理器为 npm，删除两个 pnpm 锁文件

### 一、判定依据

| 证据 | 说明 |
|---|---|
| `git ls-files` 验证 | 仓库里**唯一被跟踪的锁文件是 `package-lock.json`**；`pnpm-lock.yaml` 从未提交（`pathspec did not match`） |
| `node_modules/.modules.yaml` | 记录 `"packageManager": "pnpm@11.28.5"`，时间 2026-12-17，说明曾用 pnpm 装过一次 |
| `pnpm --version` | 直接报错 `packages field missing or empty`，**pnpm 环境本身不可用** |
| `npm --version` | 11.6.2，正常 |
| `启动.bat` | 直接调 `node node_modules/vite/bin/vite.js`，不经过任何包管理器 |
| 部署流程 | 项目规则写的是 `npm run build` |

结论：日常与部署都以 **npm** 为准；那两个 `pnpm-lock.yaml` 是一次性尝试的残留。

### 二、删除

| 文件 | 大小 |
|---|---|
| `pnpm-lock.yaml`（根目录） | 186 KB |
| `backend/pnpm-lock.yaml` | 92 KB |

保留 `package-lock.json`（227 KB）与 `backend/package-lock.json`（152 KB）。

### 三、备注

- 两个 pnpm 锁文件从未被 git 跟踪，删除后 `git status` 无锁文件变化，无需提交删除记录
- 当前 `node_modules` 仍是 pnpm 装出的结构，不影响 `npm run build` 与 `npm run dev`（vite 直接按目录解析依赖）
- 若之后执行 `npm install`，npm 会按 `package-lock.json` 重装，结构会自动回归 npm 布局
