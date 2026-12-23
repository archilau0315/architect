# 调试日志

## 2026-12-23｜E5 方案册（六页骨架 + 溯源，纯后端）

- 模块：`backend/services/studioExport/`（新建目录：`index.js`/`theme.js`/`deckSource.js`/`pages.js`/`trace.js`/`htmlDeck.js`/`legacy.js`）、`backend/services/studioExport.js`（删除，改为目录）、`backend/services/jobRunner.js`、`backend/routes/jobs.js`、`backend/scripts/check-deck.js`（新建）
- 变更简述：
  1. **拆模块不推翻**：原 `studioExport.js` 165 行原样搬进 `legacy.js`，`buildPptx({title, slides})`、`buildHtmlFile({title, html})` 行为一行不变；`require('./studioExport')` 自动指向新目录，`reportService`、`deliverableService` 无需改动。
  2. **六页骨架**：封面 → 设计条件 → 方向对比 → 单方向深化 → 技术指标 → 附录 · 溯源。顺序固定，页数按内容算，单册上限 30 页；没有效果图时直接报 `EMPTY_DECK`，不产出空册。
  3. **两套模板按册选**：`theme.js` 存设计令牌。模板 A 黑荧绿（`#0A0A0A` / `#39FF14`，满版图压角标题）；模板 B 瑞士风（`#FFFFFF` / 灰绿 `#5F7161`，左上标题 + 细线 + 左对齐正文）。默认 B，**不按页混搭**。
  4. **数据来源两种**：调用方直接给 `directions/compare/metrics/brief`；或只给 `projectId`，由 `deckSource.js` 从该用户该项目的成功图片/视频任务里自动收图并带出溯源（只读自己的任务，不越权取项目成员的）。
  5. **溯源附录**：每张图记录模型、参数（尺寸/控制强度/是否真蒙版）、参考资产、技能、提示词；PPTX 每页 4 条，单页图的右下角标「溯源 P{n}」指向附录页码（不放假链接）；HTML 里是点开即展开的 `<details>`。
  6. **对比页带差异度**：2-4 张并排 + 图注 + 「像素差 / 结构相似」，页脚固定一句「非几何精度，不可用于工程校核」。
  7. **双通道**：`buildDeck()` 一次产出 PPTX 与单文件 HTML（内联样式、无外部依赖、可直接打印成 PDF）。
  8. **任务链路**：`ppt` 任务给了 `input.deck` 就走方案册分支，`output.files` 同时含 pptx 与 html，并回写模板、正文页数、溯源页数；老 `input.slides` 逻辑完全保留。`POST /api/jobs` 的校验也同步放行 `deck`。
  9. **自检**：`node backend/scripts/check-deck.js`，22 条断言覆盖页数骨架（8 页）、模板令牌（B 灰绿 / A 荧光绿）、同参数可复现、PPTX 落盘、HTML 含溯源与声明、模板 A 出册、旧接口兼容、空册报错、链路静态契约。
- 备注：
  1. **仍然是纯后端**，画布与现有界面未改；方案册入口等前端接线时再用。
  2. 模块行数：`deckSource` 209、`pages` 216、`legacy` 165、`htmlDeck` 146、`trace` 97、`index` 74、`theme` 52，全部远低于 500 行上限。
  3. 图片只读本地 `uploads/studio` 产物；拿不到本地文件时该页跳过图片并留一行说明，导出不中断。HTML 通道可直接用公网地址，不受此限。
  4. 本轮**没有新增或修改任何数据库结构**，上云时不需要额外 SQL；E4 的 `variants.sql` 仍留到上云那次一起执行。
  5. 验证：7 个新模块与改动文件全部 `node --check` 通过；`check-deck.js` 22 项、`check-variants.js` 18 项、`check-capability.js` 19 项、`check-mask.js` 14 项、`check-prompt-compiler.js` 26 项全 PASS；`npx tsc --noEmit` 仍是既有 11 条（全部来自 `architect/backend/*.js` 旧副本）；`npm run build` 成功 18.24s。
  6. 上线顺序（与 E4 合并执行）：宝塔执行 `database/variants.sql` → 上传 `backend/services/variantService.js`、`backend/services/studioExport/`（整个目录）、`backend/services/jobRunner.js`、`backend/routes/jobs.js`，并**删除服务器上的旧 `backend/services/studioExport.js`** → `pm2 restart kbitai-api`。
