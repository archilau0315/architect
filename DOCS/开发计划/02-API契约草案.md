# 02 API 契约草案 v0.1（阶段 B）

> 状态：草案；批准后随 B-01..B-09 逐项实现。  
> 基地址：开发环境 `http://127.0.0.1:3001`；前端经 Vite `/aitools/architect` 代理。  
> 身份：Studio UI 用 `X-Session-Token`；外部 Agent 用 `X-Studio-Api-Key`/Bearer（沿用 P15，后续加 scopes）。

## 1. 通用约定

- 所有接口返回 JSON；错误统一 `{ "error": { "code": "SNAKE_CASE", "message": "中文可读信息", "details": {} } }`。
- ID 沿用现有数值型 ID（JSON 中以 number 传输；超过 2^53 前不涉及）；版本为整数递增。
- 时间 ISO 8601（服务端返回 UTC 或带时区）；分页：`?limit=&cursor=`，返回 `{ items, nextCursor }`。
- 写操作支持 `Idempotency-Key` 头；同一 key 重复提交返回同一结果。
- 长任务返回 `202 { "runId": 123, "status": "queued" }`；查询任务运行状态轮询，后续可加 SSE。
- 作用域：所有查询/写入必须带 `user_id`（服务端从会话/Token 取，不接受请求自报），项目资源需校验 `project_id` 归属。
- 错误码（阶段 B 至少）：

| code | HTTP | 含义 |
|---|---|---|
| `UNAUTHORIZED` / `STUDIO_API_KEY_*` | 401 | 未登录 / 外部 key 无效或缺失 |
| `FORBIDDEN_SCOPE` | 403 | 外部 token 作用域不足或越权访问项目 |
| `NOT_FOUND` | 404 | 对象不存在或无权访问 |
| `VALIDATION_FAILED` | 400 | 参数校验失败（`details.fields`） |
| `GATE_PENDING` | 409 | 必需审批门未通过（`details.gate`） |
| `GATE_REJECTED` | 409 | 上游被退回/拒绝 |
| `CONSENT_REQUIRED` | 428 | 需数据外发同意（返回 preview 摘要） |
| `CONSENT_DENIED` | 403 | 同意被拒/已撤销 |
| `EGRESS_BLOCKED` | 403 | 出口网关策略拒绝（含默认拒绝、未接入网关的直连调用） |
| `SOURCE_GRANT_REVOKED` | 410 | 来源授权已撤销、需重新授权 |
| `UPSTREAM_STALE` | 409 | 上游已变更，下游需重跑 |
| `TASK_RUN_CONFLICT` | 409 | 任务正在运行/幂等冲突 |
| `VERSION_CONFLICT` | 409 | 乐观锁版本不匹配（如 Brief 锁定后编辑） |
| `PROVIDER_UNAVAILABLE` | 502 | 上游模型/媒体服务失败（可触发提示后回退） |
| `CONSENT_REQUIRED` 的 preview 可直接由 `/consents/preview` 返回 200 | — | UI 用 preview 先展示再确认 |

## 2. 端点清单（阶段 B）

### 2.1 项目与来源授权（复用 + 新增）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects` / `/api/projects/:id` | 复用现有；后续返回来源授权状态摘要 |
| POST | `/api/projects/:id/source-grants` | 授权本地目录只读；`{ rootPath, excludes?: string[], readOnly: true }`；服务端按本机白名单校验；返回 grant |
| GET | `/api/projects/:id/source-grants` | 列出授权与状态（不返回敏感内容） |
| DELETE | `/api/projects/:id/source-grants/:grantId` | 撤销授权；返回 `{ revoked: true }`；后续检索不再命中（审计保留哈希引用） |

### 2.2 设计 Brief（新）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/design-brief` | 获取当前设计 Brief 与版本列表/状态 |
| POST | `/api/projects/:id/design-brief/draft` | `{ sourceIds?: number[], instruction?: string }`；从授权/选中的来源抽取草稿（阶段 B 可先规则+模型，但走网关/同意）；返回 draft 与来源/缺项 |
| PATCH | `/api/design-briefs/:id` | 编辑草稿字段；`{ content, sources?, missing?, expectedVersion }`；已 confirmed 时返回 `VERSION_CONFLICT`（需新建版本） |
| POST | `/api/design-briefs/:id/confirm` | G1 确认；写 Review、锁定版本；`{ comment? }`；返回 `{ status:'confirmed', version }` |
| POST | `/api/design-briefs/:id/revise` | 从当前版本创建新草稿版本（新版本号；列出受影响的下游对象）；返回 `{ version, affected }` |
| GET | `/api/design-briefs/:id/versions` | 历史版本（只读） |

### 2.3 方向（新）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/directions` | 列出方向（含状态、版本/关联 design brief version） |
| POST | `/api/projects/:id/directions` | 新建方向（`title, summary, payload, briefVersionId`）；可批量建议 |
| PATCH | `/api/directions/:id` | 编辑 proposed 方向内容 |
| POST | `/api/directions/:id/decision` | G2 决策：`{ decision: 'approved'|'rejected'|'archive', comment? }`；批准即写 Review；同一项目可保留多个 rejected/archived |
| GET | `/api/directions/:id` | 方向详情（含来源/比较数据） |

### 2.4 任务单/任务与运行（兼容 + 新）

> 现有 `/api/briefs` 是任务单（TaskPlan）；阶段 B 保持兼容，逐步补充新字段与运行端点。新增 `/api/task-plans` 作为语义别名（同实现），旧客户端不迁移。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/api/briefs`（兼容）、`/api/task-plans`（别名） | 列表/新建任务单；新建时可关联 `designBriefVersionId` |
| GET | `/api/briefs/:id`（兼容）、`/api/task-plans/:id` | 任务单及任务项（由后端投影状态/版本） |
| POST | `/api/task-plans/:id/plan` | 拆解任务模板（沿用现计划逻辑；可带 `directionId`） |
| POST | `/api/task-plans/:id/tasks` | 新增任务项（可选依赖/指派/技能范围） |
| POST | `/api/tasks/:id/dependencies` | `{ dependsOnTaskId }`；校验不形成环；返回依赖 |
| DELETE | `/api/tasks/:id/dependencies/:dependsOnTaskId` | 移除依赖 |
| POST | `/api/tasks/:id/run` | 创建新 TaskRun（todo/failed 可用）；校验 G1/G2；返回 `202 { runId, status }` |
| POST | `/api/tasks/:id/cancel` | 取消进行中的运行（写 cancelled；记录操作者/时间） |
| POST | `/api/tasks/:id/rerun` | 显式重跑（新 run；不覆盖历史） |
| GET | `/api/tasks/:id/runs` | 运行历史（输入快照摘要、状态、错误、费用） |
| GET | `/api/task-runs/:id` | 单次运行详情 |
| POST | `/api/tasks/:id/review` | 审核：`{ decision:'approved'|'returned', comment, targetRunId? }`；退回必须有意见 |
| GET | `/api/projects/:id/tasks?status=&directionId=` | 项目任务图/筛选 |

> 旧的 `/api/briefs/:id/run-all` 在阶段 B 保留兼容：内部转化为依赖有序的任务运行；G1/G2 未过时返回 `GATE_PENDING`。

### 2.5 产物与来源（新）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/artifacts?kind=&directionId=` | 产物列表（含当前版本与状态） |
| GET | `/api/artifacts/:id` | 产物详情/版本列表 |
| GET | `/api/artifacts/:id/versions/:version` | 版本文档（来源链接、参数、模型、技能版本） |
| POST | `/api/artifacts/:id/adopt` | `{ version }` 设为采用（不改历史版本文件） |
| GET | `/api/artifacts/:id/download` | 受权限校验的下载（替代裸 URL 暴露） |

登记/生成由任务执行内部完成；阶段 B 不开放任意外部上传伪造 TaskRun 溯源（上传作为新 Artifact 时标 `manual` 来源）。

### 2.6 同意与模型调用（新）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/consents/preview` | `{ projectId, taskId?, taskRunId?, purpose, provider?, model?, dataScope? }` → 返回 `{ required, scopeSummary, provider, model, isFreeEndpoint, feeEstimate, currency, warnings[] }`（不产生外发） |
| POST | `/api/consents` | 确认同意：`{ previewToken 或字段..., decision:'grant'|'deny', ttlMinutes? }`；写 Consent 记录并返回 id |
| GET | `/api/projects/:id/consents` | 同意记录（有效/已撤销/过期） |
| DELETE | `/api/consents/:id` | 撤销同意；后续同用途调用将被拒绝 |
| GET | `/api/projects/:id/model-calls` | 模型调用记录（provider/model/purpose/费用/回退/状态） |
| GET | `/api/model-calls/:id` | 单次调用详情（输入摘要，不含原文全文） |

**服务端不变量**：任何模型/媒体调用入口内部必须先 `consent.assert(purpose, provider, model, scope)`；未接入网关的直接调用由静态检查/测试禁止。

### 2.7 交付物与 G3（新 + 兼容）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/deliverables` | 交付版本列表（新表；过渡期合并旧 `kbit_deliverables`） |
| POST | `/api/projects/:id/deliverables` | `{ title, formats:['pptx','html']|['pptx','html','package'], designBriefVersionId, directionId, artifactVersionIds? }`；生成新版本；返回 `{ id, version, status:'draft' }` |
| GET | `/api/projects/:id/deliverables/:id/versions` | 历史版本 |
| POST | `/api/deliverables/:id/finalize` | G3：仅允许在生成完成且预览通过后；写 Review；返回 `{ status:'final' }` 或 `GATE_PENDING` |
| GET | `/api/deliverables/:id/package` | 离线包（含来源清单/素材/技能/模型记录摘要）；权限校验 |

> 现有 `/api/deliverables/items/:id` 等旧接口保留；阶段 B 让旧导出也登记到新版本表（`legacy_deliverable_id`）以便统一跟踪。

### 2.8 画布投影（新）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/canvas/projection` | 返回画布展示所需的后端投影：方向/任务/运行/产物/审批/员工状态（按 ref 检索） |
| GET | `/api/projects/:id/canvas/nodes?type=` | 可选分页节点数据（由 projection 获取） |

- **布局仍由** `POST /api/studio/documents`（现有）保存到 `kbit_studio_documents.snapshot_json`；新快照节点带 `ref_type/ref_id`。
- 画布命令统一走各领域 API（方向决策、任务 run/cancel、审批、产物 adopt、交付 finalize）；不新增“画布直接改事实”的万能接口。
- 删除画布节点 = 仅改布局；忽略清单（`kbit_canvas_ignored`）保留为布局偏好，不删除 Artifact。

### 2.9 审批、审计与员工（新/扩展）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/reviews?gate=&status=` | 审批记录 |
| POST | `/api/reviews/:id/decide` | `{ decision:'approved'|'returned', comment }`；仅当前待审可决 |
| GET | `/api/projects/:id/audit` | 审计（分页/动作筛选） |
| GET | `/api/agents` / `/api/agents/:id` | 员工角色（阶段 D 扩展 schema/权限；阶段 B 复用现有） |

## 3. 关键时序（请求级）

### 3.1 Brief 确认与下游放行

```text
POST /projects/18/design-brief/draft        → draft v1 + sources + missing
PATCH /design-briefs/9                     → 人工修订
POST /design-briefs/9/confirm (G1)         → confirmed v1（Review approved）
POST /task-plans/26/plan {designBriefVersionId:...} → tasks
POST /tasks/51/run → 409 GATE_PENDING      （未完成 G2 时）
POST /directions/5/decision {approved}      → G2 approved
POST /tasks/51/run → 202 {runId}
```

### 3.2 任务执行前的同意与回退

```text
POST /tasks/51/run → 202 run 101（状态 queued）
GET  /task-runs/101 → requiresConsent: true（或执行器内部先请求 preview）
POST /consents/preview {taskId:51, purpose:'image', provider:'agnes'} → {provider, model, scopeSummary, isFreeEndpoint, feeEstimate}
POST /consents {decision:'grant', ...} → consent 77
执行器：egress-gateway.assert → Agnes 调用
  若 Agnes 不可用：写 failed model_call 摘要；不静默切换；返回/更新 run 需求：需用户同意 OpenRouter
POST /consents/preview {purpose:'image', provider:'openrouter', model:'...'} → 提示后用户 grant → 回退调用（fallback_of 记录）
```

### 3.3 交付 G3

```text
POST /projects/18/deliverables {formats:['pptx','html','package']} → deliverable v1 draft
POST /deliverables/12/finalize → G3 pending / final（写 Review）
GET  /deliverables/12/package → 离线包（含来源清单）
```

## 4. 兼容与弃用策略

- 阶段 B **不改名**现有 `/api/briefs`、`/api/deliverables/items/:id` 等路径；新增 `/api/task-plans` 别名与 `/api/projects/:id/deliverables` 新入口。
- 新字段均为可选；旧客户端不传时行为保持现状或走兼容开关。
- 旧媒体生成接口（`/api/media/generate` 等）保留可用，但阶段 B 起需经 egress-gateway/同意流程；开发期开关可按用途控制。
- 外部 API（`/api/studio-api`）保留 v1；阶段 B 增 purpose/scopes 与同意相关端点，破坏性变更必须发布 v2。

## 5. 安全要点

- 响应永不返回 key 明文/密文；模型调用只返回摘要。
- 下载接口校验 `user_id + project_id` 归属；本地文件路径不允许穿越。
- 同意 preview 不产生外发；consent 记录不可篡改（只追加状态与撤销时间）。
- 审批/同意/交付/技能发布写审计；审计不可原地改。
- 所有自由文本（Brief、解读、提示词）在进入云调用前按策略脱敏/截断；日志不记全文。

## 6. 待评审点

1. 同意 preview 的 `previewToken` 形式与有效期（建议 10 分钟、一次性）；
2. 任务完成是否自动触发下游（阶段 B 可先手动/明确 run；自动编排评估后在 B-04 决定）；
3. 任务运行是否采用 SSE 还是先轮询（阶段 B 先轮询，后续加 SSE）；
4. 交付物的“采用版本”与“最终版本”关系（建议：G3 批准的确切版本为 final，后续版本为 draft）。
