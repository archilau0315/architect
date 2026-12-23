# 调试日志

## 2026-12-23｜E1 参考资产层（后端 + 最小前端入口）

- 模块：`backend/services/referenceAssetService.js`（新建 202 行）、`backend/routes/referenceAssets.js`（新建 82 行）、`database/p1_reference_assets.sql`（新建）、`backend/services/jobRunner.js`、`backend/server.js`、`backend/scripts/check-reference-assets.js`（新建 184 行）、`backend/scripts/check-agents.js`、`src/studio/api/studioClient.ts`、`src/studio/panels/CardInspector.tsx`、`src/studio/canvas/cardJobs.ts`
- 变更简述：
  1. **参考图变成资产**（`kbit_reference_assets`）：url + role（结构/构图/主体/风格/材质/环境）+ 名称 + 来源 + 来源任务号 + 可选绑定设计语言。`project_id` 为空表示跨项目通用参考；同一参考集上限 9 张（对齐 Vizcom Collection），停用的不占名额。
  2. **角色决定投递**：`toReferences()` 输出 `{assetId, url, role, label}`，与 `promptCompiler` 的 `references` 契约完全一致——结构图优先直传，模型不支持参考图（`multiRef` 为 0）就自动转成文字约束并给出 `REFERENCE_TEXT_ONLY` 告警，不静默丢图。
  3. **出图自动复用**：`jobRunner.applyReferenceAssets()` 在「员工 → 设计语言 → 参考资产 → 知识」链路里占一环。只有显式传 `referenceAssetIds`，或 `useReferenceAssets: true` 且带 `projectId` 时才查库；按 url 去重，不重复投递；出图结果多带 `referenceAssets`（assetId/role/label），任务记录里就能看到"这张图来自哪个资产、当什么角色用"。
  4. **画布跟随**：`cardJobs.ts` 的 image 任务在带 `projectId` 时传 `useReferenceAssets: true`，与设计语言同一开关口径；没建参考资产的项目走原路径，入参一字不变。
  5. **最小前端入口**：`CardInspector` 图片卡新增「参考资产」一行——选角色（六选一）+ 填名称 + 「存为参考资产」，调 `/api/reference-assets` 落库。只加这一段，卡片其余字段与布局原样。
  6. **接口**：`/api/reference-assets` 提供列表（含角色表和上限）、`/resolve`（这次出图实际会用到的图与角色，供预览）、保存（POST/PATCH 同一入口）、删除。
  7. **降级**：表没建、列缺失一律当作"没有参考资产"，列表空、注入跳过，保存/删除时明确提示先执行 SQL（503），不抛 500、不影响既有任务。
  8. **自检**：`node backend/scripts/check-reference-assets.js`，44 条断言覆盖角色归一、行解析、投递形态、与编译器联动（结构优先/超限转文字/告警）、同一资产复用结果一致、缺表降级与参数校验、接线契约、SQL 可重复执行。
- 备注：
  1. **SQL 只写不执行**：`database/p1_reference_assets.sql` 已就绪，上云时与 `variants.sql`、`p1_agents_arch.sql`、`p2_design_language.sql` 一起执行，再上传后端文件并 `pm2 restart kbitai-api`。
  2. 8 个自检全部通过：reference-assets 44、design-language 50、capability 19、mask 14、prompt-compiler 26、variants 18、deck 22、agents 23。`check-agents.js` 的链路断言改为"员工 → 设计语言 → 参考资产 → 知识"，先压空白再匹配，避免跨行书写导致误判。
  3. `npx tsc --noEmit` 仍是既有 11 条（全部来自未跟踪旧副本 `architect/backend/*.js`），无新增；`npm run build` 18.43s 成功。
  4. 面板式管理（列表/编辑/删除）这次没做，只做了"把这张图存成资产"的最小闭环；需要集中管理时按设计语言面板同一范式补一个面板即可。
  5. 本地无后端与数据库，未做浏览器实操验证；未执行 SQL 前，卡片上的保存会返回 503 并提示先建表，其它卡片功能不受影响。
