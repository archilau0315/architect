# F-01 最小真实试点报告（Lindfield 独立住宅）

- 日期：2026-12-17
- 项目：Lindfield 独立住宅 · 方案提案（projectId=18）
- 模型：`openrouter/free`（provider `openrouter`）
- 方式：HTTP API + 后端 jobRunner 真实调用
- 助手：小M

## 1. 试点范围

按用户授权，使用真实模型与少量费用，走通最小链路：

1. 创建并确认 Design Brief（G1）
2. 生成并选定设计方向（G2）
3. 新建试点任务单，模板拆解 17 个任务项
4. 追加 1 个自定义任务项，通过任务运行链路调用真实 chat 模型
5. 人工审核通过
6. 装配汇报 v2、与 v1 比较、导出离线包
7. 生成项目复盘技能候选（草稿）

## 2. 实际结果

| 步骤 | 结果 |
|---|---|
| Design Brief | Brief id=4，v1 `confirmed`（G1 通过） |
| 方向 | 生成 3 个方向；选定 id=6「横向展开 · 院落起居」（G2 通过） |
| 试点任务单 | brief id=47，`template:architecture`，17 个任务项 |
| 真实模型任务 | item id=473「F-01 真实模型校验：方案风险清单」（kind=`custom`），run id=7 |
| 模型/用量 | provider `openrouter`、model `openrouter/free`；耗时 9.1s；tokens 1476 prompt + 490 completion = 1966 |
| 模型输出 | 3 条方案风险与建议（地形高差基础成本、车库动线与入口冲突、钢木石材质连接/排水） |
| 人工审核 | item 473 → `done` + `passed` |
| 汇报 | report id=4，version=2「F-01 Lindfield 最小试点汇报（真实模型版）」 |
| 版本比较 | v1→v2 `changed: true`；显示 tasks 章节变化 |
| 离线包 | 19 个文件：报告 HTML + manifest + 17 个交付文件；manifest sources=1，licenses=0（项目暂无标签许可） |
| 复盘候选 | candidate id=4「复盘候选 · Lindfield 独立住宅 · 方案提案」，`draft`，未自动发布 |

## 3. 发现的问题与修复

### 3.1 已修复：startItem 任务字段解构 bug

- 现象：第一次真实调用失败：`BAD_REQUEST: text content parts must carry a string "text" (got undefined)`
- 根因：RBAC 运行授权改造中，`startItem` 把 `await db.query(...)` 的返回数组当成 rows 使用，导致 `item` 实际是 `[rows, fields]`，`title/instruction/brief_title` 全为 undefined
- 修复：`startItem` 正确取 `(await db.query(...))[0]`；RBAC 分支保持 `authorizeItemRun` 返回行对象
- 回归：`tools/f01-startitem-input-tests.mjs` 4/4 通过（stub chooseProvider + stub createJob，断言消息含任务 instruction 与标题）
- 该 bug 影响所有 `startItem` 调用（不限于 RBAC），本次真实试点暴露后修复

### 3.2 待决策：模板任务默认是本地生成

- `architecture` 模板的 17 个任务（research/strategy/visual/plan/review 等）全部命中 `KINDS`/特殊分支，由本地确定性内容生成，不调用模型
- 只有 `custom` 等未列入 KINDS 的任务类型才进入 chat 模型调用
- 结论：若希望模板任务走真实模型，需要产品决策（成本/一致性）后再调整；本次真实模型调用通过 `custom` 任务完成

### 3.3 其他观察

1. `task_runs` 记录的 `provider/model` 字段为空（仅在 `kbit_jobs`/job 详情可见），建议后续从 job 回填便于列表展示。
2. 汇报任务章节很长且包含历史/重复任务项，建议后续在装配时去重/摘要。
3. 本次首次失败留下失败 run/job 记录（run id=4），已保留用于审计；后续可增加清理或标记说明。
4. 项目当前存在试点任务单 46/47、若干 local 生成任务（run 5/6）与汇报 v1/v2、复盘候选 3/4（草稿），均未删除；如不需要可在项目页手动清理。

## 4. 指标记录（本次最小试点）

- 真实模型调用成功：1 次（成功）
- 真实模型耗时：约 9.1s
- Token 使用：1966（prompt 1476 + completion 490）
- 人工审核：1 个任务通过
- 来源追溯：manifest sources=1；许可标签=0（项目未标注）
- 生成交付文件：17 个（沿用已有交付版本）
- 复盘技能候选：1 个（草稿）

## 5. 下一步

1. 由用户查看汇报 v2 与复盘候选（草稿），决定是否发布技能候选；
2. ~~决策模板任务是否默认调用真实模型~~ → 用户已选 1：模板任务默认调用真实模型，已实施并验证（见第 6 节）；
3. ~~修复小项：task_run 回填 provider/model、汇报任务章节去重/摘要~~ → 已完成，见第 7 节；
4. 后续 F-01 扩展试点（G1→G2→真实模型→审核→G3→见面包→候选）已具备链路；CAD/BIM/三维/几何分析按用户决定继续暂缓。

## 6. 模板任务默认模型化（后续验证，2026-12-17）

- 用户选择：模板任务默认调用真实模型。
- 实现：
  - `briefService.startItem` 对 `KINDS` 模板任务，有可用模型时不再直接本地生成，而是走 `jobRunner` chat 模型；
  - 无可用模型时回退本地生成（保持无 Key 环境可用）；
  - 显式设置 `STUDIO_TEMPLATE_TASKS_LOCAL=true` 可恢复全部本地生成。
  - 注：`precedent` / `references` / `mediaplan` 专用分支本次保持不变。
- 回归：`tools/f01-startitem-input-tests.mjs` 扩展为 **6/6 通过**（新增模板任务走 chat、无模型回退本地生成）。
- 真实验证：
  - Lindfield 模板任务 item id=456「场地与约束」（kind=research），run id=8；
  - `openrouter/free`，succeeded，耗时 9.1s，tokens 2005 prompt + 175 completion = 2180；
  - 输出 5 条场地硬约束（红线、退界未标注、高差约 1.8m、双车位/独立入口、钢木石坡屋顶）；
  - 人工审核通过；汇报生成 v3「F-01 Lindfield 最小试点汇报（模板模型版）」，离线包 19 个文件；
  - 汇报 v3 HTML：http://localhost:3001/api/upload/studio/report-18-v3-1797494690305.html
  - 汇报 v3 离线包：http://localhost:3001/api/upload/studio/report-18-v3-offline-1797494690338.zip
- 说明：run 记录的 provider/model 仍为空，实际 provider/model/usage 在 job 记录中（后续待回填）。

## 7. 后续小项修复（2026-12-17 继续迭代）

### 7.1 task_run provider/model 回填

- `taskRunService.startTaskRun`：创建 job 后读取 job 的 provider_key/model，写入 run 的 provider/model
- `taskRunService.syncRun`：同步 job 状态时用 COALESCE 补齐 run 的 provider/model
- 历史数据回填：对主库 task_runs 关联 kbit_jobs 回填 3 条（run 7/8/4 等）；run 7/8 现在直接显示 `openrouter / openrouter/free`
- 回归：新增 `tools/f01-taskrun-metadata-tests.mjs` **3/3 通过**（stub startItem + 测试库）

### 7.2 汇报任务章节去重/摘要

- `reportService` 任务章节按 `kind + title` 去重保留最新一条，并增加状态摘要头
- 回归：`tools/stage-e-report-tests.mjs` 扩到 **11/11 通过**（重复任务只保留最新输出）
- Lindfield 汇报 v4 验证：
  - tasks 章节从原始 47 条去重为 18 条（done 4 · todo 14）
  - v3 → v4 比较：tasks 章节 changed
  - 汇报 v4 HTML：http://localhost:3001/api/upload/studio/report-18-v4-1797494864813.html
  - 汇报 v4 离线包：http://localhost:3001/api/upload/studio/report-18-v4-offline-1797494864858.zip

## 8. G3 交付验收扩展（2026-12-17 继续）

- Lindfield 原有 17 个交付版本均为 draft；本次执行 G3 验收并全部转 final：
  - G3：approved=true，reviewId=11，finalCount=17，pendingDraftCount=0
- 项目交付包导出：`http://localhost:3001/api/upload/studio/project-18-package-1797494952395.zip`（26 个文件）
- 汇报 v5「F-01 Lindfield 最小试点汇报（G3 交付版）」：
  - HTML：http://localhost:3001/api/upload/studio/report-18-v5-1797494952411.html
  - 离线包：http://localhost:3001/api/upload/studio/report-18-v5-offline-1797494952483.zip（19 个文件）
- 说明：G3 将 17 个 draft 全部转 final（包括历史重复版本）；后续如需按版本挑选，应先用 delivery 版本管理清理/选择。

## 9. 测试收尾与决定（2026-12-17）

- 模板任务默认模型化后，运行授权回归已适配（测试任务改为 kind=custom，避免本地兜底掩盖模型路径）
  - `rbac-run-authorization-tests`：**9/9 通过**
- F-01 + 阶段 E 全套回归：**57/57 通过**
  - f01-startitem-input-tests 6/6、f01-taskrun-metadata-tests 3/3
  - stage-e-tags 8/8、stage-e-assets 9/9、stage-e-report 11/11、stage-e-retro 7/7、stage-e-pilot 13/13
- 决定：
  - 复盘候选 id=3/4 保持草稿，不自动发布（需人工确认/走 C-03 流程）
  - 试点历史数据（brief 46/47、run 4~8、汇报 v1~v5、17 个 final 交付版本）保留，不做删除
  - 后续扩展试点（更多真实模型任务/更多方向）待用户另行指定，当前 F-01 最小试点收尾
