# 调试日志

## 2026-12-24｜多参考图全量投递 + 历史 tsc 类型错误清零

- 模块：`src/studio/canvas/cardJobs.ts`、`src/ui/Chip.tsx`、`src/ui/Panel.tsx`、`src/vite-env.d.ts`、`tsconfig.json`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`、`src/studio/screens/ProjectsScreen.tsx`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/cards/CardBody.tsx`、`src/studio/panels/ArtifactsPanel.tsx`、`components/ConversationView.tsx`、`components/Layout.tsx`、`components/video/VideoControlsPanel.tsx`、`components/video/VideoPreviewPanel.tsx`、`services/geminiVideoService.ts`、`App.tsx`

### 一、多参考图（对话栏挂多张图，不再只用第一张）

原来卡片任务只取一张：附件里有多张图时，第二张起被拼成一句「另有 N 张图」的文字说明，等于没生效。

改为：

- 附件里的图片全部作为 `references` 传给后端，角色统一为 `structure`
- 后端按模型能力分配：能直传的张数按 `capability.image.multiRef`（未声明时按协议常量，Agnes 为 1 张）直传，多出来的转「文字约束」，不再静默丢弃
- 连线来的底图只在**没有附件图**时兜底，避免和用户选的图打架
- 视频通道仍只吃首帧，卡片提示里如实写「视频仅采用第一张作为首帧」

验证：`npm run build` 通过；`node backend/scripts/check-reference-assets.js` 全部通过。

### 二、tsc 类型错误 85 → 0

根本原因（最关键的一条）：`@tldraw/tlschema` 的 `package.json` 里 `exports` 只有 `import`/`require`，**没有 types 字段**，且 `dist-esm` 下没有 `index.d.ts`，类型只存在于 `dist-cjs/index.d.ts`。`moduleResolution: bundler` 解析不到类型 → `types.ts` 里的 `declare module '@tldraw/tlschema'` 报 TS2664，模块增强失效 → `'studio-card'` 不在 `TLShape['type']` 联合里 → 连锁触发 TS2367 / TS2339(`never`) / TS2344。

修法：`tsconfig.json` 加 `paths` 把 `@tldraw/tlschema` 指向 CJS 声明文件。这一条让错误从 85 直接降到 52。

其余逐条最小修复：

| 位置 | 问题 | 修法 |
|---|---|---|
| `src/ui/Chip.tsx` | 约 30 处调用传了 `style`，组件不支持 | `ChipProps` 加 `style`，透传到 `<span>` |
| `src/ui/Panel.tsx` | `title` 与 `HTMLAttributes.title: string` 冲突 | 改为 `Omit<..., 'title'>` |
| `src/vite-env.d.ts`（新增） | `import.meta.env` 无类型 | 加 `/// <reference types="vite/client" />` |
| `components/Layout.tsx` | 与 `'en'` 比较，但 `Language` 只有 `'en-US'` | 改成 `'en-US'` |
| `components/video/*` | React 19 下 `useRef<T>(null)` 是 `RefObject<T \| null>` | 三个 ref 类型补 `\| null` |
| `components/ConversationView.tsx` | `MODE_ICONS` 不接受 `style` | 类型加 `style` 并真的透传给 lucide 图标 |
| `services/geminiVideoService.ts` | `requestBody.prompt` 是 `unknown` 调 `.substring` | `String(...)` 包一层 |
| `src/studio/canvas/StudioCanvas.tsx` | `StudioModel` 没有 `name` | 改用 `label` |
| `src/studio/cards/CardBody.tsx` | `shape as { props: never }` 转换不兼容 | 改 `as unknown as { props: StudioCardProps }` |
| `src/studio/panels/ArtifactsPanel.tsx` | `version.links` 可能为空 | `?.length ?? 0`，map 走 `\|\| []` |
| `src/studio/screens/KnowledgeScreen.tsx` | 详情类型缺 `assets` | 补 `assets` 字段（后端本来就返回） |
| `src/studio/screens/ProjectsScreen.tsx` | 表单初值缺 `templateKey`；`Project` 缺 `templateName` | 各补一处 |
| `src/studio/api/studioClient.ts` | `createBrief` 缺 `projectId`（后端已支持） | 入参类型补上 |
| `App.tsx` | 回调参数隐式 any | 显式 `(usage: any)` |

最终 `npx tsc --noEmit` 输出 0 条错误，`npm run build` 通过（16.05s）。

- 备注：
  1. 只改类型与传参，不改任何运行时逻辑；`Chip` 加 `style` 后原来被丢弃的内联样式现在真的生效（字号、外边距会有细微视觉变化，属预期）
  2. `ConversationView.tsx` 同时带有前序未提交的字号类名迁移（`text-[13px]` → `kb-fs-14` 等），一并入库
  3. 本轮未改后端代码，无需重启 pm2
  4. 前端已部署：`dist` 打包上传 → 解压覆盖 `/www/wwwroot/kbitai.com.cn/aitools/architect`，旧 `assets` 已清理；首页与 `assets/index-CnSO2NtY.js` 均返回 200；旧版本备份在 `/tmp/kb_dist_bak_202612241652`
