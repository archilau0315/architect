# 调试日志

## 2026-12-23｜E6 设计语言库（纯后端）

- 模块：`backend/services/designLanguageService.js`（新建）、`backend/routes/designLanguage.js`（新建）、`database/p2_design_language.sql`（新建）、`backend/services/jobRunner.js`、`backend/services/briefService.js`、`backend/services/skillService.js`、`backend/server.js`、`backend/scripts/check-design-language.js`（新建）、`backend/scripts/check-agents.js`
- 变更简述：
  1. **四类字段落库**（`kbit_design_languages`）：材质与构造（常用材料/构造做法/节点习惯）、色彩体系（主色/辅色/黑白灰比例/用色规则）、表达习惯（构图/光线/镜头/图面密度）、规范约束（必须出现 + 禁止出现负向清单）。四类各存一个 JSON 列，验收规则另存 `rules_json`，形态与技能 `rules` 完全一致。
  2. **继承与局部覆写**：`project_id` 为空是公司级语言，项目级用 `parent_id` 指向公司语言；合并时父级打底、子级非空字段覆盖，必须/禁止清单取并集（合规项只增不减），验收规则按 `type+值` 去重；继承链最多 3 层并做环检测。
  3. **编译成提示词前缀**：`toPromptPrefix()` 输出「设计语言：名称（继承：公司 → 项目）+ 四类要点」，`jobRunner.applyDesignLanguage()` 把它拼在 `style` 位——就是编译器里现成的【风格与设计语言】段落，不需要改 `promptCompiler` 一行。只有显式传 `designLanguageId`，或 `useDesignLanguage: true` 且带 `projectId` 时才查库，既有出图调用提示词一字不变。
  4. **验收清单**：`toChecklist()` 把主色/辅色里的色值、短要素转 `contains`，负向清单转 `notContains`；长句（>20 字）不转规则，避免"换个说法就判缺失"的误报。`applyChecklist()` 直接调 `skillService.validateRules`，`briefService` 保存审核结果时追加「### 设计语言校验」，与原有技能校验同一范式。
  5. **技能类型扩展**：`skillService.KINDS` 增加 `design_language`，SQL 里同步把 ENUM 加上去（可重复执行），设计语言可以按技能存/读。
  6. **接口**：`/api/design-languages` 提供列表、保存（新增/PATCH 同一入口）、删除、`/resolve`（返回合并后的语言 + 前缀 + 清单，供前端预览）。删除父级时把子级 `parent_id` 置空，不留悬空引用。
  7. **降级**：表没建、列缺失（`ER_NO_SUCH_TABLE`/`ER_BAD_FIELD_ERROR`）一律当作"没有设计语言"，列表返回空、注入跳过、保存时明确提示先执行 SQL，不抛 500。
  8. **自检**：`node backend/scripts/check-design-language.js`，44 条断言覆盖字段归一、坏 JSON 降级、继承覆写、清单并集、前缀内容与空项剔除、编译进 style 位且可复现、清单转规则与误报防护、接线契约、SQL 可重复执行。
- 备注：
  1. **纯后端 + 一个 SQL 脚本**，界面未动；设计语言管理面板属于前端（预算 ≤300 行），按你的要求不碰。
  2. 7 个自检全部通过：design-language 44、capability 19、mask 14、prompt-compiler 26、variants 18、deck 22、agents 23。`check-agents.js` 里"先定员工再注入技能"的断言改为按新链路（员工 → 设计语言 → 知识）判断，判定意图不变。
  3. `designLanguageService.js` 331 行（预算 ≤350）；`npx tsc --noEmit` 仍是既有 11 条（旧副本 `architect/backend/*.js`），`npm run build` 18.45s 成功。
  4. 上云时与 E4/E5/E8 一起执行 SQL：`database/variants.sql`、`database/p1_agents_arch.sql`、`database/p2_design_language.sql`，再上传后端文件（新增 `designLanguageService.js`、`routes/designLanguage.js`），最后 `pm2 restart kbitai-api`。

## 2026-12-23｜E6 设计语言管理面板（前端，299 行）

- 模块：`src/studio/panels/DesignLanguagePanel.tsx`（新建）、`src/studio/screens/KnowledgeScreen.tsx`、`src/studio/api/studioClient.ts`、`backend/services/designLanguageService.js`、`backend/services/jobRunner.js`
- 变更简述：
  1. **独立面板**：知识库页右侧新增一张「设计语言」卡片，不改动任何既有组件与布局；`KnowledgeScreen` 只加一行 import + 一行渲染，原知识列表、检索、技能、治理面板全部原样。
  2. **列表分组**：先列「本项目」再列「公司默认」，每条显示作用域、继承来源、版本，可预览提示词、编辑、删除、启停。
  3. **编辑表单**：名称/作用域/继承三选一，四类字段（材质构造 3 项、色彩 4 项、表达 4 项）各一格；必须出现、禁止出现各一个多行框（一行一条）；验收规则可选，格式与技能 rules 一致（`contains: 内容 | 失败提示`）。
  4. **提示词预览**：调 `/api/design-languages/resolve`，直接显示这段会拼进【风格与设计语言】的文本与验收规则条数，保存前就能看到效果。
  5. **接口客户端**：`studioClient.ts` 新增 `fetchDesignLanguages / saveDesignLanguage / deleteDesignLanguage / resolveDesignLanguage` 与 `DesignLanguage` 类型，沿用统一 `request` 封装（自动带 token、同意弹窗、错误码）。
  6. **两处后端小修**：①显式指定的语言即使已停用也能解析（供预览），自动挑选仍只认启用的；②出图注入前判断 `enabled === false` 直接跳过，停用即真正不参与生成。
- 备注：
  1. 面板 299 行，符合「前端管理面板 ≤300 行」预算；`KnowledgeScreen` 622 → 624 行，未超 800。
  2. `npx tsc --noEmit` 仍是既有 11 条（旧副本 `architect/backend/*.js`），`npm run build` 18.51s 成功；`check-design-language.js` 44 条回归全通过。
  3. 本地无后端与数据库，未做浏览器实操验证；上云执行 `database/p2_design_language.sql` 后面板才真正有数据，未执行时面板显示「新库需先执行 SQL」提示，不影响其它功能。
  4. 标签沿用知识库页现有中文写法（该页无 i18n 双轨），未新增独立翻译层。

## 2026-12-23｜E6 收尾：生成侧自动生效 + 成果溯源

- 模块：`src/studio/canvas/cardJobs.ts`、`backend/services/jobRunner.js`、`backend/services/studioExport/deckSource.js`、`backend/services/studioExport/trace.js`、`backend/scripts/check-design-language.js`、`.trae/rules/ArchitectRule.md`
- 变更简述：
  1. **画布出图真的用上设计语言**：之前面板只能建、能预览，出图没人传参，注入永远不触发。现在 `cardJobs.ts` 的 image 任务在带 `projectId` 时传 `useDesignLanguage: true`，后端按「项目级语言 → 公司级语言」自动解析并拼进【风格与设计语言】；没建语言的项目走原路径，提示词一字不变。
  2. **成果溯源补上语言**：`runImage` 结果多带 `designLanguage`（名称/来源/继承链/验收条数）；`deckSource.traceFromRow` 归一只留名称与继承链（不把整份规则塞进档案）；方案册与 HTML 汇报的溯源附录多一行「设计语言：X（继承：公司 → 项目）」。
  3. **规则更新**：按用户 2026-12-23 新规则，`.trae/rules/ArchitectRule.md` 的「UI 保护：严禁修改 UI」改为「UI 可修改，改动前说明范围，遵循最小化原则」；同步写入项目记忆 Hard Constraints。
- 备注：
  1. 自检扩到 50 条，新增 4 条溯源/接线断言；`check-design-language` 与 `check-deck` 均全通过。
  2. `tsc --noEmit` 仍 11 条既有旧副本报错，`npm run build` 18.55s 成功。
  3. 设计语言注入只做出图；视频仍是纯 prompt，需要时按同一函数加一个分支即可。
  4. 面板里「≤300 行」是我起草方案文档时定的预算（doc 第 429 行），不是用户规则；用户已放行 UI 改造，后续面板若超 300 行只按「≤500 优先、>800 必须拆」执行。


