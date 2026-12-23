# 调试日志

## 2026-12-23｜E7 知识与技能分路注入 + 结构债盘点

- 模块：`backend/services/jobRunner.js`、`backend/services/knowledgeService.js`、`src/studio/canvas/cardJobs.ts`、`tsconfig.json`、`components/`（删文件）、`DOCS/AI能力改造方案-v1.0-2026-12-23.md`
- 变更简述：
  1. **方案文档升到 v1.1**：加「修订记录」表；修正「3 个无引用文件」为 2 个；E7 闸门从「按 job 类型」改为「按用途」；补 `knowledgeProfile` 字段说明与长度预算。
  2. `knowledgeService.js` 新增 `buildTaskContext(userId, {profile, query, kind, roleKey, limit})`，按档位取技能与片段：`chat` 4000 字全量、`ppt` 2000 字（template+style）、`html` 3000 字、`image` 800 字（style+fact，去掉 checklist，输出「风格与材质：…」短句）、`video` 600 字（只 style）。原 `buildContext` 降级为 `chat` 档位的薄封装，签名与返回结构不变。
  3. `jobRunner.js` 重写 `applyKnowledge`：新增 `resolveKnowledgeProfile`，优先级 `input.knowledgeProfile` > `job.type`；`ppt` / `html` / `video_merge` / `knowledge_import` 直接跳过（这几种 job 不调模型）。`chat/ppt/html` 注入到 system 首条，`image/video` 把风格短句前置到 `prompt`；命中结果写回 `knowledgeCitations` / `knowledgeSkills`。
  4. `cardJobs.ts` 出图、出片补 `useKnowledge: true`；PPT 大纲补 `knowledgeProfile: 'ppt'`；HTML 页面补 `knowledgeProfile: 'html'`。
  5. 删除确认无引用的 `components/ImageGenerator.tsx`（1204 行）与 `components/BetaApplicationBanner.tsx`（240 行）。`src/studio/panels/ApiTokenPanel.tsx` **保留**——被 `ModelMarketPanel.tsx:17` 引入并渲染。
- 备注：
  1. `tsconfig.json` 曾尝试把 `architect/` 移出 include，实测**回退**：移出后 `tsc --noEmit` 报错从 11 条涨到 118 条（16 条是 `studio-card` 的 tldraw 全局类型增补失效，另有一批 `ChipProps.style` 连锁报错），说明旧副本一直在掩盖真实类型错误。该项暂缓，已写进方案文档 §5.3 与修订记录。现 11 条报错全部来自 `architect/backend/*.js` 的语法问题，与本次改动无关。
  2. 出图/出片采用**显式开启**（必须传 `useKnowledge: true`），避免影响经典版既有出图调用；聊天默认开启、可传 `false` 关闭。
  3. 验证：`node --check` 两个后端文件通过；`node -e` 调用 `buildTaskContext({profile:'image'})` 在无数据库环境下按预期降级为空上下文，不抛错；`npx tsc -p tsconfig.json --noEmit` 无新增报错；`npm run build` 成功（3131 模块，22.51s）。
  4. `npm run test:smoke` 7 项全 FAIL，原因是本地没起后端（fetch failed），属环境缺失，不是代码问题；按项目规则本地不启动后端，故未补测。
  5. 后端改动未部署，线上仍是旧逻辑；浏览器实测需等后端上传并 `pm2 restart kbitai-api` 后再做。
