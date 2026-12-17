# RBAC 多用户协作验收报告

- 日期：2026-12-17
- 分支：`feat/studio-stage-b`
- 助手：小M
- 计划：`DOCS/开发计划/RBAC-00-多用户协作计划草案.md`
- 状态：**RBAC-01 ~ RBAC-05 验收通过（有明确非目标/遗留）**

## 1. 任务包状态

| 任务包 | 状态 | 交付摘要 |
|---|---|---|
| RBAC-01 成员与角色 | ✅ | `kbit_project_members`、`rbacService`、成员 API、项目 owner 回填 |
| RBAC-02 资源访问 | ✅ | 项目路由守卫、统一资源守卫；briefs/taskRuns/delivery/knowledge/canvas/jobs/directions/designBrief G1/技能共享/运行链路成员访问 |
| RBAC-03 审批人分离 | ✅ | 任务审核、项目技能 G4 版本、技能候选审核分离（禁止自审） |
| RBAC-04 成员与审核 UI | ✅ | 项目成员面板（邀请/改角色/移除）、审核提交人/审批人显示 |
| RBAC-05 验收 | ✅ | 服务级试点、协同流程、浏览器会话 HTTP 链路 |

## 2. 自动化测试（本轮全量实跑）

| 脚本 | 结果 |
|---|---|
| `rbac-role-tests.mjs` | 15 / 15 |
| `rbac-access-tests.mjs` | 9 / 9 |
| `rbac-review-separation-tests.mjs` | 7 / 7 |
| `rbac-pilot-tests.mjs` | 9 / 9 |
| `rbac-g4-separation-tests.mjs` | 6 / 6 |
| `rbac-brief-member-tests.mjs` | 7 / 7 |
| `rbac-taskrun-member-tests.mjs` | 9 / 9 |
| `rbac-delivery-member-tests.mjs` | 5 / 5 |
| `rbac-knowledge-member-tests.mjs` | 8 / 8 |
| `rbac-canvas-member-tests.mjs` | 9 / 9 |
| `rbac-projection-member-tests.mjs` | 7 / 7 |
| `rbac-jobs-member-tests.mjs` | 10 / 10 |
| `rbac-direction-member-tests.mjs` | 7 / 7 |
| `rbac-designbrief-member-tests.mjs` | 9 / 9 |
| `rbac-run-authorization-tests.mjs` | 9 / 9 |
| `rbac-skill-share-tests.mjs` | 7 / 7 |
| `rbac-skill-version-member-tests.mjs` | 5 / 5 |
| `rbac-skill-candidate-review-tests.mjs` | 7 / 7 |
| `rbac-collab-flow-tests.mjs` | 8 / 8 |
| `rbac-resource-guard-tests.mjs` | 16 / 16 |
| **合计** | **169 / 169** |

说明：本轮运行期间 WSL 的 MySQL 曾闲置停止，重启后全部通过；测试均强制测试库 `kbitai0302_test_stageb` 并清理临时数据。

## 3. 浏览器验证

1. **成员面板**（迭代 63/66）：邀请、角色下拉（editor→reviewer）、移除均经浏览器验证并落库。
2. **多用户会话**（迭代 67）：通过 legacy 会话令牌切换 owner/editor/outsider，owner/editor 项目列表见项目，outsider 不可见。
3. **浏览器会话 HTTP 协同链路**（迭代 82）：
   - editor 建任务单 → plan（7 个 AI 任务项）→ 提交任务项 review
   - reviewer 审核队列看到任务（提交人显示）
   - viewer 审批 → 403 `RBAC_FORBIDDEN`
   - reviewer 审批通过 (done/passed)
   - viewer 可读最终任务项；outsider 读任务单 403

## 4. 关键实现

- **守卫**：`middleware/rbacResourceGuard.js` 在 `/api` 前解析 briefs/directions/taskRuns/deliverables/knowledge/reports/artifacts 等项目归属；非成员 403、viewer 只读。
- **服务层**：briefService、taskRunService、deliveryService、knowledgeService、directionService/designBriefService、skillService/skillGovernanceService、canvasProjectionService、studio 文档/投影、jobs/jobRunner 均加入 RBAC 成员读取/写角色分支。
- **关闭开关**：`STUDIO_V2_RBAC` 默认关闭；关闭时保持原 owner-only 行为。
- **测试工具**：20 个 `tools/rbac-*.mjs` 测试脚本（约 169 项检查），覆盖服务层、HTTP 路由 mock/临时端口与真实浏览器会话。

## 5. 明确非目标 / 遗留

1. **Provider Key 与模型预算**：任务仍使用执行人的 key/预算；项目共享模型配额/计费未实现（editor 运行 owner 的任务会使用 editor 自己的 key）。
2. **G1/G2/G3 自审策略**：任务审核、G4 版本、技能候选已禁止自审；设计 Brief G1、方向 G2、交付 G3 目前只做角色校验（owner/editor 或 owner/reviewer），未统一加"提交人不能自审"规则，需要产品决策后再加。
3. **Job 重试归属**：项目 editor 可取消/重试 owner 的 job，但重试仍以原 job 的 `user_id`/provider key 执行，费用仍归原 owner。
4. **真实模型运行**：运行授权测试用 stub `chooseProvider`（NO_MODEL）验证权限链，未在 RBAC 下真实调用外部模型。
5. **技能管理范围**：项目技能列表/匹配、版本/候选只读对成员开放；技能的创建/修改/退役仍按 owner；技能候选提交/审核已按角色分离。
6. **浏览器 UI 完整点击**：RBAC-05 浏览器验证主要是会话 + HTTP 链路；完整 UI 协作点击（任务页运行按钮、审核工作台逐项）未全部录制。
7. **UI 权限提示**：部分面板按数据可见，但按钮的禁用/角色提示仍不完整。
8. **运维环境**：WSL MySQL 在长时间空闲后会停止（本次全量回归中途发生）；跑测试/使用后端前需确认 `service mysql start` 与 3306 可用。

## 6. 结论

RBAC 多用户协作主要目标（角色矩阵、项目访问、资源级成员可见/写权限、审批分离、成员与审核 UI、双用户/浏览器 HTTP 协同验收）已达成，20 个自动化脚本 169 项检查全部通过。第 5 节的 provider 配额、G1/G2/G3 自审策略、job 重试计费等属于需要产品决策的后续工作，不阻塞当前 RBAC 开关的使用。
