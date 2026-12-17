# RBAC 与多用户协作计划草案

- 日期：2026-12-17
- 状态：草案（阶段 D 验收后单独立项）
- 依据：阶段 D 残留「多用户 RBAC / 审批人分离」；现有 `kbit_users` 无角色/组织字段
- 助手：小M

## 1. 目标

1. 项目级多用户协作：成员可被邀请到项目并拥有角色；
2. 角色权限清晰：owner / editor / reviewer / viewer；
3. 审批人分离：提交人/作者不能审批自己的提交（G1/G2/G3/G4/任务审核）；
4. 所有越权操作返回明确 403，并写审计；
5. 兼容单用户现状：`STUDIO_V2_RBAC` 默认关闭，关闭时行为不变。

## 2. 非目标（本期不做）

- 组织/租户/席位计费、SSO、企业目录同步；
- 实时多人光标/编辑冲突合并；
- 文件级细粒度 ACL（先项目级）；
- 跨项目共享技能库/公司级技能（先保留用户级技能）。

## 3. 角色与权限矩阵（建议）

| 动作 | owner | editor | reviewer | viewer |
|---|---|---|---|---|
| 查看项目/知识/任务/画布 | ✅ | ✅ | ✅ | ✅ |
| 编辑项目/Brief/方向/任务/知识 | ✅ | ✅ | ❌ | ❌ |
| 运行任务/生成媒体/生成交付 | ✅ | ✅ | ❌ | ❌ |
| 提交审核/反馈 | ✅ | ✅ | ❌ | ❌ |
| G1/G2/G3/任务审核通过/退回 | ✅（非提交人） | ❌ | ✅（非提交人） | ❌ |
| 管理成员/邀请/移除 | ✅ | ❌ | ❌ | ❌ |
| 导出/删除项目 | ✅ | ❌ | ❌ | ❌ |

- 同项目至少保留 1 个 owner；owner 不能被降级/移除到 0 个。
- 提交人字段：项目 owner、Brief/方向创建人、任务项/运行创建人、交付创建人；审批时校验 `actor != author`。
- G4 技能审批：技能可能无 project_id；本期先要求「非技能 owner 的 reviewer 角色成员」或 owner（非技能 owner）审批；后续再做公司级技能库。

## 4. 数据模型（建议）

```sql
CREATE TABLE kbit_project_members (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  user_id VARCHAR(191) NOT NULL,
  role ENUM('owner','editor','reviewer','viewer') NOT NULL DEFAULT 'viewer',
  invited_by VARCHAR(191) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_project_member (project_id, user_id),
  KEY idx_project_member_user (user_id, project_id)
);
```

- 迁移时：为每个已有 `kbit_studio_projects` 的 owner 回填一条 owner 成员记录；
- 新项目创建时自动写 owner；
- 邀请：按 email 查找已有 `kbit_users`（不新建账号）；未注册邮箱先拒绝并提示；
- 审批人：`kbit_reviews.reviewer` 写实际审批 user id；新增 `submitted_by` 可选字段（若现有资源 owner 可推断则先不新增）。

## 5. 工作包（建议）

| ID | 任务包 | 范围 | DoD |
|---|---|---|---|
| RBAC-01 ✅ | 成员表与权限服务（2026-12-17 已实施） | 迁移、回填、成员 CRUD（owner）、角色校验 helper | 成员/角色 CRUD；至少保留 1 owner；越权 403 |
| RBAC-02 🟡 | 项目资源鉴权（2026-12-17：开关、项目列表/读取成员化、项目路由守卫、项目 update/masterPlan 支持 editor 已实施；其他资源待接入） | projects/briefs/directions/tasks/deliveries/knowledge/canvas/jobs 接入 `assertProjectPermission` | editor 可编辑、reviewer 可审不可改、viewer 只读；开关关闭兼容 |
| RBAC-03 ✅ | 审批人分离（2026-12-17：任务审核 + 项目技能 G4 审批已实施；非项目技能仍 owner-only） | 审核提交记录 author/submittedBy；approve/return 校验审批人不同；工作台过滤我可审的 | 自审被拒绝；reviewer 可审；owner 非提交人可审；审计记录 |
| RBAC-04 ✅ | 成员与审核 UI（2026-12-17：项目成员面板邀请/角色下拉/移除、审核 UI 提交人/审批人显示已实施；浏览器验证邀请/移除/角色变更） | 项目成员面板（邀请/改角色/移除）、审核工作台显示提交人/审批人 | 浏览器验证成员邀请/角色变更/审批人分离 |
| RBAC-05 ✅ | 验收（2026-12-17：服务级双用户试点 9/9 + 协同流程 8/8；浏览器会话 HTTP 链路：editor 建单/plan/提交→reviewer 队列/审批→viewer 只读→非成员 403 已验证；修复审核路由 403 映射） | 双用户试点：owner 建项目→邀请 editor 与 reviewer→editor 提交→reviewer 审批→viewer 只读；越权测试 | 自动化 + 浏览器；退出/降级 owner 保护；审计齐全 |

## 6. 建议默认决策

1. 开关 `STUDIO_V2_RBAC` 默认关闭；开启后新项目自动建 owner，历史项目按迁移回填。
2. 邀请只针对已有用户邮箱；不自动注册、不发邮件（可后续加通知）。
3. 审批人必须是项目成员中的 reviewer 或 owner，且不是提交人；`viewer` 不可审批。
4. owner 可审批非自己提交的内容；自己提交的需要另一名 reviewer 或另一名 owner。
5. 审计 action 统一 `rbac.member.*`、`rbac.review.denied` 等。
6. G4 技能审批先按技能 owner 排除；公司级技能库另立阶段 E 议题。

## 7. 测试计划

- `tools/rbac-role-tests.mjs`：角色权限矩阵、成员 CRUD、最后 owner 保护。
- `tools/rbac-access-tests.mjs`：关键接口 owner/editor/reviewer/viewer 访问。
- `tools/rbac-review-separation-tests.mjs`：提交人不可自审、reviewer/owner 可审、viewer 不可审。
- `tools/rbac-pilot-tests.mjs`：双用户项目全链 + 越权 + 审计。
- 回归：阶段 B/C/D 全部脚本 + studio-tests。

## 8. 风险

- 用户表无组织/角色：跨项目 reviewer 需先按项目成员邀请，不能全局审批；
- 现有资源 author 字段不统一：需先梳理 project/brief/direction/item/run/deliverable/skill 的作者来源；
- 关闭开关时旧行为保留，但一旦开启，未加成员的老用户可能无权访问：迁移必须回填 owner；
- 多用户通知/邀请体验暂缺，需先用 owner 手动加成员。
