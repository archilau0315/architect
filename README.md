<div align="center">

<img src="DOCS/images/logo.png" alt="Chief Image Architect" width="120" />

# 首席图像架构师 · Chief Image Architect

**一站式 AI 视觉创作工作台 —— 对话、生图、视频，一个工作台全部完成**

简体中文 ｜ English　（本文档中英双语，同文件对照 / Bilingual in one file）

<br />

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Redux Toolkit](https://img.shields.io/badge/Redux_Toolkit-2-764ABC?style=flat-square&logo=redux&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=flat-square&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?style=flat-square&logo=mysql&logoColor=white)
![FFmpeg.wasm](https://img.shields.io/badge/FFmpeg.wasm-0.12-F00000?style=flat-square&logo=ffmpeg&logoColor=white)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)

</div>

---

`首席图像架构师` 是一个面向内容创作者的 **AI 视觉创作工作台**，把智能对话、AI 图像生成与编辑、AI 视频生成整合进统一的深色高端界面。图像 EXIF 水印与浏览器端 FFmpeg 视频水印保障作品版权；邀请码、积分套餐与管理后台构成完整的商业化闭环。

## 📸 产品预览

<div align="center">
<img src="DOCS/images/screenshot-architect.jpg" alt="图像架构师工作台" width="820" />
</div>

| 图像生成与编辑 | AI 视频导演台 |
| :---: | :---: |
| ![图像](DOCS/images/screenshot-inpaint.jpg) | ![视频](DOCS/images/screenshot-video.jpg) |

> 更多截图见 [`DOCS/images/`](DOCS/images/)。

## 📑 目录

- [核心特性](#-核心特性)
- [数字工作室](#-数字工作室--digital-studio)
- [技术栈](#-技术栈)
- [快速开始](#-快速开始)
- [项目结构](#-项目结构)
- [系统架构](#-系统架构)
- [环境变量](#-环境变量)
- [部署文档](#-部署文档)
- [路线图](#-路线图)
- [常见问题](#-常见问题)
- [版权声明](#-版权声明)

## ✨ 核心特性

### 🎨 首席图像架构师
- **AI 图像生成**：基于大模型的文生图 / 图生图，支持风格化提示词
- **局部重绘（Inpaint）**：涂抹区域即可重绘，精准修改画面局部
- **截图裁剪**：内置截图与裁剪工具，快速取材再创作
- **风格迁移**：参考图风格一键迁移
- **版权水印**：写入 EXIF 元数据 + 可视水印（`piexifjs`），保障作品归属

### 💬 AI 对话
- 基于 **Google Gemini**（`@google/genai`）的多模态对话
- **联网增强**：海外 Tavily 搜索 + 国内百度图像搜索双通道
- 图像理解与分析，对话结果可直接流转到生图 / 视频模块

### 🎬 动漫导演控制台
- **AI 视频生成**：经后端网关提交任务、轮询进度、自动恢复
- **浏览器端视频处理**：`FFmpeg.wasm` + Web Worker，视频加水印不占服务器算力
- 视频结果持久化，刷新 / 切换页面后自动从服务端恢复播放

### 🧭 数字工作室
- **项目制工作台**：项目 → 画布 → 任务单 → 交付物一条线，素材与知识按项目归档
- **无限画布**：对话 / 图片 / 视频 / PPT / HTML 五类卡片，框选批量重跑、对比浮层、局部重绘
- **视频流程**：分镜节点串联、端口连线、先预演再执行，节点留 5 个版本
- **全站中英双语**：导航、页面、面板、画布、流程一键切换，即时生效无需刷新

### 🏢 平台能力
- 邀请码注册、登录鉴权、密码重置
- 积分 / 套餐计费、用量统计、在线支付
- Beta 申请审核与独立管理后台

## 🧭 数字工作室 / Digital Studio

Studio 是项目制工作台：一个项目包含画布、知识资料、数字员工、任务单与交付物。
Studio is a project-based workspace: each project holds a canvas, knowledge sources, digital staff, task briefs and deliverables.

### 入口 / Entry

- 默认进入 Studio；经典版保留在 `#/classic`
- 项目 → 新建项目 / 打开本地文件夹（系统文件夹选择框）
- 导航顶部 Logo 可自定义：点 Logo 上传图片（自动裁成 128×128 存浏览器本地）或恢复默认
- 导航底部：主题按钮在 **亮色 / 暗色** 两态间切换；`EN / 中` 切换界面语言，均即时生效
- 主题与语言都记在浏览器本地，刷新后保持上次选择
- 界面语言为全站中英双语，见下文「界面语言 / Interface language」

### 模块 / Modules

| 模块 Module | 前端 Frontend | 说明 Description |
|---|---|---|
| 项目 Projects | `src/studio/screens/ProjectsScreen.tsx` | 现状地形图、设计条件、本地目录、行业模板 |
| 画布 Canvas | `src/studio/canvas/*` | tldraw 无限画布，对话 / 图片 / 视频 / PPT / HTML 卡片 |
| 知识库 Knowledge | `KnowledgeScreen.tsx` | 本地目录导入、PDF/DOCX 解析、切分检索、技能开关、关联图片 |
| 数字员工 Staff | `AgentsScreen.tsx` | 内置岗位（资料研究 / 概念设计 / 视觉设计 / 校核 / 汇报编辑）+ 自定义；停用岗位保留不删 |
| 任务单 Briefs | `TasksScreen.tsx` | 模板或 AI 拆解、看板、执行、审核 |
| 素材与生成 Media | `panels/MediaPanel.tsx` | AI 出图 / AI 视频 / AI 配乐三条通道，参考图、尺寸、时长、首帧、本地配乐 |
| 视频流程 Flow | `flow/*` | 5 类节点（创意输入 / 分镜 / 关键帧 / 视频 / 成片）+ 端口连线 + 确认点 + 版本存档 |
| 设计语言库 Design language | `panels/DesignLanguagePanel.tsx` | 可命名、可启停的风格预设，出图时自动注入，成果记录所用语言 |
| 技能治理 Skills | `panels/SkillGovernancePanel.tsx` | AI 提案 + 人工确认的三级转化，版本回滚与 G4 审批 |
| 同意与授权 Consent | `panels/ConsentDialog.tsx` · `ConsentPanel.tsx` | 按用途授权、设置有效期、随时撤销，敏感动作前弹确认 |
| 模型市场 Models | `panels/ModelMarketPanel.tsx` | 模型能力矩阵、分辨率与时长档位、Key 绑定 |
| 交付物 Deliverables | `DeliverablesScreen.tsx` | PPTX / HTML 生成、版本、审核、下载 |
| 作品 Gallery | `GalleryScreen.tsx` | 生成图片按用户隔离归档，支持对比与删除 |
| 用量 Usage | `UsageScreen.tsx` | 按 Key 的用量与阈值报警 |

后端核心：`backend/services/` 下 `projectsService`、`knowledgeService`、`agentService`、`briefService`、`deliverableService`、`visionService`、`templateService`。
AI 执行内核：`backend/services/airun/`（`index` 总调度 / `input` 输入装配 / `lifecycle` 状态机 / `progress` 进度广播 / `usage` 用量记账 / `executors` 下的 text、image、video、local 四类执行器）；`services/jobRunner.js` 只做排队、并发与超时看门狗。
Backend core lives in `backend/services/` with the same module names.
AI runtime kernel: `backend/services/airun/` (`index` orchestration / `input` assembly / `lifecycle` state machine / `progress` SSE / `usage` metering / `executors` for text, image, video, local); `services/jobRunner.js` only handles queueing, concurrency and the timeout watchdog.

### 界面语言 / Interface language

- 全站中英双语：页面、面板、画布、视频流程、导航外壳、工具页的文案统一由 `TEXT = { zh, en }` 文案表驱动，英文文案按产品用语撰写而非直译
- 切换**即时生效，无需刷新**：`StudioUiProvider` 内跟随上下文；Provider 外的外壳与独立页面用 `useLang()` 订阅全局变更；非 React 模块（请求层、流程执行、卡片任务）用 `currentLang()` 读取当前语言
- 语言偏好存于 `localStorage`；代码注释与日志保持中文；发给模型的提示词模板、写入数据库的审核原因不随语言切换

### 行业模板 / Industry templates

建筑 / 空间、品牌 / 营销、电商、教育、游戏（文档与提案级）。
Architecture, brand, e-commerce, education, game (documents and proposals only).

### 开发开关 / Dev switches

```env
# backend/.env
DEV_NO_AUTH=true                 # 开发期免登录
OPENROUTER_API_KEY=sk-or-...     # 识图与免费对话兜底
STUDIO_PUBLIC_BASE=http://localhost:3001  # 交付物/图片本地地址
ALLOW_ANY_PATH=true              # 开发期允许所有本地盘；生产删除
# IMPORT_ROOTS=                  # 或精确限定目录
```

### 本地启动 / Run locally

1. 双击 `启动.bat`（后端 3001 + 前端 3000 + 自动开浏览器）
2. 数据库：MySQL 在 WSL Ubuntu-22.04 内，`启动.bat` 会自动启动并保活 WSL
3. 双击 `停止.bat` 释放端口
4. 数据库迁移见 `database/*.sql`（可重复执行）
5. 冒烟检查：`node tools/studio-smoke.mjs`
6. 回归测试：`node tools/studio-tests.mjs`（面积 / 平面 / 总图 / 大纲 / 材料 / 版式 / 金额校验）
7. 验收与部署清单：[DOCS/Studio-P5-验收与部署清单.md](DOCS/Studio-P5-验收与部署清单.md)

> ⚠️ 发布前务必先删除 `dist/` 再构建：`outDir` 在项目根之外，Vite 不会自动清空，历次产物会层层堆叠，把旧文件一起推到服务器。

## 🛠 技术栈

| 分层 | 技术 |
| --- | --- |
| 前端框架 | React 19、TypeScript 5.8、Vite 6 |
| 状态与样式 | Redux Toolkit、Tailwind CSS 4、设计令牌（`src/studio/ui/tokens.css`）、lucide-react |
| 画布与流程 | tldraw 5.7（无限画布）、自研节点流程引擎 |
| 浏览器能力 | FFmpeg.wasm、Web Worker、piexifjs、Canvas / Blob、pptxgenjs |
| AI 能力 | Google Gemini（`@google/genai`）、第三方视频生成网关 |
| 后端 | Node.js (≥18)、Express、MySQL 5.7+、PM2 |
| 运维 | Nginx 反向代理、Let's Encrypt SSL、宝塔面板 |

## 🚀 快速开始

### 环境要求

- Node.js ≥ 18
- npm ≥ 9（或 pnpm / yarn 等价命令）
- MySQL 5.7+（仅本地运行后端时需要）

### 前端

```bash
# 1. 安装依赖
npm install

# 2. 启动开发服务器（默认 http://localhost:3000/aitools/architect/）
npm run dev

# 3. 类型检查
npm run lint

# 4. 生产构建（先删旧产物，避免历史文件堆叠；产物输出至 dist/）
rm -rf dist
npm run build

# 5. 本地预览构建产物
npm run preview

# 6. 桌面客户端（Electron 薄壳，连线上 api.kbitai.com.cn）
npm run dev:electron     # 开发模式：起 vite 后自动开桌面窗口
npm run build:desktop    # 构建桌面产物 dist-desktop/
npm run make:portable    # 打绿色版（免安装），产物在 release/portable/，启动 Start-ChiefImageArchitect.bat
npm run dist:desktop     # 打 NSIS 安装包，产物在 release/ChiefImageArchitect-Setup-<version>.exe
```

> 安装包打包借用 ArchiKen 的 electron-builder（根目录依赖与其不兼容），可用环境变量
> `ELECTRON_BUILDER_CLI` 指定其它 builder；安装后桌面/开始菜单快捷方式自动带 `--no-sandbox`。
> Installer build reuses ArchiKen's electron-builder (override with `ELECTRON_BUILDER_CLI`);
> installed shortcuts are created with `--no-sandbox`.

> 绿色版解压后双击 `Start-ChiefImageArchitect.bat` 启动；不要直接双击 `electron.exe`，
> 当前环境必须带 `--no-sandbox` 参数，启动器已内置。
> 想在桌面放一个带应用图标的快捷方式，运行一次 `Create-Shortcut.bat`（解压到新位置后需重新运行）。
> Portable build: unzip and run `Start-ChiefImageArchitect.bat`; do not double-click `electron.exe`
> (this environment requires the `--no-sandbox` flag, already included in the launcher).
> Run `Create-Shortcut.bat` once to create a desktop shortcut with the app icon (re-run after moving the folder).

> 桌面客户端只提供「本地素材库」能力：指向硬盘目录、不复制文件，勾选后压缩上传；
> 业务数据仍全部走 `https://api.kbitai.com.cn`，本地不建库。
> Desktop client only adds a local-library capability (points at a folder, copies nothing);
> all business data still goes to `https://api.kbitai.com.cn`.

> 开发环境下接口统一经 Vite 代理转发，无需本地启动后端即可联调（详见
> [`vite.config.ts`](vite.config.ts) 中的 `server.proxy`）。

### 后端（可选）

```bash
cd backend
npm install
cp .env.example .env   # 按下文「环境变量」填写
mysql -u root -p < database.sql   # 导入数据库
npm start              # 或使用 PM2：pm2 start ecosystem.config.js
```

## 📂 项目结构

```
.
├── App.tsx                  # 应用入口与三大模块调度
├── index.tsx                # React 挂载
├── components/              # UI 组件（图像生成、重绘、视频、对话、魔法学校视频工作室等）
├── services/                # 业务服务层（AI、水印、API、用量、视频等）
├── src/
│   ├── shell/               # 应用外壳与导航（Logo 自定义、主题与语言切换）
│   ├── studio/              # 数字工作室
│   │   ├── screens/         # 项目 / 知识库 / 员工 / 任务 / 交付 / 用量 / 作品
│   │   ├── canvas/          # tldraw 无限画布、底栏输入、卡片任务与批量重跑
│   │   ├── panels/          # 素材、设计语言、技能治理、报告、同意、模型市场等面板
│   │   ├── flow/            # 视频流程：节点定义、连线校验、执行与存档
│   │   ├── cards/           # 五类卡片渲染、灯箱、对比浮层、局部重绘
│   │   ├── api/             # studio 请求层与错误文案映射
│   │   └── ui/              # 设计令牌 tokens.css、主题与语言 theme.tsx
│   ├── kit/                 # 组件速查页
│   ├── store/               # Redux Toolkit 状态（各 slice）
│   ├── hooks/               # 自定义 Hooks
│   ├── config/              # 套餐等前端配置
│   └── styles/              # 全局样式
├── legal/                   # 隐私政策与服务条款
├── i18n/                    # 多语言文案
├── vite.config.ts           # Vite 构建与开发代理配置
├── backend/                 # Express 后端
│   ├── server.js            # 服务入口
│   ├── routes/              # 路由（鉴权、视频网关、支付、用量等）
│   ├── controllers/         # 控制器
│   ├── services/            # 服务层
│   ├── middleware/          # 中间件
│   └── ecosystem.config.js  # PM2 配置
├── database/                # 数据库脚本
├── deploy/                  # Nginx 等部署配置参考
└── DOCS/
    ├── DEPLOY.md            # 完整部署手册
    └── images/              # README 截图素材
```

## 🏗 系统架构

```mermaid
flowchart LR
    U["🌐 用户浏览器<br/>React SPA"] -->|HTTPS| N["Nginx<br/>静态资源 / 反向代理 / SSL"]
    N -->|"静态资源<br/>/aitools/architect/"| S["前端构建产物"]
    N -->|"/api/*"| A["Express API<br/>PM2 守护"]
    A --> M[("MySQL<br/>用户 / 积分 / 用量")]
    A --> G["Google Gemini<br/>多模态对话"]
    A --> V["视频生成网关<br/>任务提交 / 轮询"]
    A --> T["搜索服务<br/>Tavily / 百度图像"]
    W["FFmpeg.wasm<br/>Web Worker"] -. 浏览器本地处理 .-> U
```

- **前端纯静态部署**，Nginx 按子路径发布并回退到 `index.html`（SPA 路由）
- **敏感密钥只存在于后端**，前端永远不直接持有第三方 API Key
- **视频水印在浏览器内完成**，服务端只负责任务编排与结果存储

## 🔧 环境变量

后端通过 `.env` 配置（参考 `backend/.env.example`）：

| 变量 | 说明 |
| --- | --- |
| `DB_HOST` / `DB_PORT` / `DB_DATABASE` | MySQL 连接信息 |
| `DB_USERNAME` / `DB_PASSWORD` | 数据库账号 |
| `JWT_SECRET` | 登录令牌签名密钥（请使用随机长字符串） |
| `ENCRYPTION_KEY` | 敏感字段加密密钥（32 字符） |
| `PH8_API_KEY` / `PH8_GATEWAY_KEY` | 视频生成网关凭证 |
| `TAVILY_API_KEY` | 海外联网搜索 |
| `BAIDU_APP_ID` / `BAIDU_API_KEY` / `BAIDU_SECRET_KEY` | 百度图像搜索 |

> ⚠️ 请勿将真实 `.env`、密钥或生产数据库提交到仓库。

## 📦 部署文档

完整的服务器要求、Nginx 配置、PM2 守护、SSL 证书与故障排查，请参阅：

**👉 [DOCS/DEPLOY.md](DOCS/DEPLOY.md)**

## 🛣 路线图

- [ ] 图像批量生成与任务队列
- [ ] 更多视频风格模型接入
- [ ] 作品云端画廊与分享页
- [ ] 水印强度与样式自定义

## ❓ 常见问题

**Q：`npm run dev` 后接口报跨域 / 证书错误？**
A：开发环境所有接口走 Vite 代理，请使用 `http://localhost:3000/aitools/architect/`
或局域网 IP 的 3000 端口访问，不要直接打开构建产物。

**Q：生产环境 502 Bad Gateway？**
A：依次检查 PM2 进程（`pm2 list`）、后端端口、Nginx 反向代理配置，详见
[部署文档](DOCS/DEPLOY.md)。

**Q：FFmpeg.wasm 首次加载较慢？**
A：核心文件约 30MB，仅在首次进入视频功能时按需加载，之后由浏览器缓存。

## 📄 版权声明

本项目代码与资源版权归 **天津匡形无界智能科技有限公司** 所有，保留所有权利（All Rights Reserved）。

未经书面授权，禁止用于商业再分发。技术交流与问题反馈欢迎提交 Issue / Pull Request。

<div align="center">
<br />
<sub>Built with ❤ by Kbit AI</sub>
</div>
