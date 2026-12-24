# 调试日志

## 2026-12-24｜补齐 Studio 底部对话栏：附件上传、参数设置、停止按钮

- 模块：`src/studio/canvas/`（`StudioCanvas.tsx`、新增 `ComposerBar.tsx`、新增 `composer.ts`、`cardJobs.ts`）、`src/studio/api/studioClient.ts`、`src/studio/ui/i18n.ts`
- 变更简述：
  1. **问题**：Studio 画布底部对话栏只有一个文本框和发送键，既不能上传文件，也没有任何参数可调，任务跑起来还停不下来。
  2. **附件（新增）**：
     - 回形针按钮选择、直接拖入、Ctrl+V 粘贴截图三种方式，最多 6 个，单个图片上限 10MB。
     - 图片：走已有 `POST /api/upload/asset` 上传成公网地址。对话任务若模型带 `vision` 能力，按多模态消息发送给模型；出图/出片任务自动作为参考图（多张时取第一张，界面会注明）。
     - 文本类（txt/md/csv/json/html/代码等）：前端直接读全文（截断 8000 字）并入本次提示词，不占知识库。
     - 文档类（PDF/Word/PPT/Excel）：复用已有 `POST /api/knowledge/upload` 解析入库，并自动打开"用项目知识库"，提问时自动检索；上传失败的附件会标红并给出原因。
  3. **参数设置（新增）**：
     - 出图：尺寸 1024×1024 / 1536×1024 / 1024×1536，张数 1-4。
     - 出片：比例 16:9 / 9:16 / 1:1，时长 4 / 8 / 12 秒。
     - 对话 / PPT / HTML：温度 0.2 / 0.7 / 1.0。
     - 公用：项目知识库开关。设置写入 `localStorage`（键 `studio-composer-settings`），下次打开沿用。
     - 默认值与改造前完全一致（1024×1024、1 张、16:9、4 秒、温度 0.7、知识库开），不做任何静默行为变化。
  4. **停止（新增）**：任务运行中发送键变为停止键，调用已有 `cancelJob`；运行期间禁止重复提交；任务结束自动复位。
  5. **结构**：抽出的 `ComposerBar.tsx`（338 行）只负责界面，`composer.ts`（172 行）只管附件与参数的纯逻辑，`StudioCanvas.tsx` 从 536 行降到 529 行，仍保持单一职责。
  6. 中英双语文案 12 条同步补齐（`attach` / `attachHint` / `attachLimit` / `attachDocTag` / `settings` / `imageSize` / `imageCount` / `aspectRatio` / `duration` / `temperature` / `useKnowledge` / `remove`）。
- 验证：
  - `npx tsc -p tsconfig.json --noEmit`：`src/`、`components/` 零报错（仅 `backend/debug_ph8_server.js`、`backend/monitor_ph8.js` 两个历史调试脚本报错，与本次无关）。
  - `npm run build` 成功，3134 个模块转换，19.75 秒，无新增告警（仅既有的大 chunk 提示）。
  - 未做线上浏览器实测：本地 dev server 未启动且上传接口需登录态，待用户 `npm run dev` 后人工点一遍。
- 备注：
  1. 未改后端任何代码、未改表结构、未改任何已有 API 路径；只复用 `/api/upload/asset` 与 `/api/knowledge/upload`。
  2. 多图仅首张作参考图，是刻意保守：避免触发提示词编译器的多参考图分支，后续要放开再单独改。
  3. 文档入库依赖登录态与项目 ID；未登录时该附件会显示失败原因，不影响其它附件。
