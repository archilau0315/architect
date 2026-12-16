# 01 数据模型与迁移 DDL 草案 v0.1

> 状态：草案，待批准；本文件不是已执行的迁移。  
> 目标：阶段 B 先加表/加列/开关/双读，旧表与旧接口在过渡期继续可用。  
> **命名冲突已核对**：现有 `kbit_briefs`/`kbit_brief_items` 是「任务单/任务项」，不是新的「设计 Brief」。新增表统一使用 `kbit_design_brief*`。

## 1. 现状核对（2026-12-16）

已存在的相关表：`kbit_studio_projects`、`kbit_briefs`、`kbit_brief_items`、`kbit_deliverables`、`kbit_agents`、`kbit_knowledge_sources/chunks/assets/import_files/skills`、`kbit_skill_runs`、`kbit_project_media`、`kbit_jobs`、`kbit_media_usage`、`kbit_canvas_ignored`、`kbit_studio_documents`、`kbit_studio_api_tokens`、`kbit_models`、`kbit_provider_registry`、`kbit_user_api_keys`、`kbit_usage_logs` 等。

关键列类型（决定迁移方式）：
- `kbit_brief_items.status` 是 `ENUM('todo','running','review','done','failed')` → 新状态需 `ALTER` 扩展枚举（不能只加值到代码）。
- `kbit_brief_items.review_status ENUM('none','passed','rejected')`。
- `kbit_knowledge_skills` 已有 `project_id, kind ENUM('style','checklist','template','fact'), status ENUM('draft','published','archived'), version, enabled, rules_json, procedure_json, tools_json, examples_json, source_refs, usage_count, pass_count` → 阶段 C 需要映射到新五类技能并增加版本/审核/候选表。
- `kbit_deliverables` 有 `brief_id, item_id, type ENUM('pptx','html','zip'), file_url, version, review_status`；G3 与来源清单一期用新 `kbit_deliverable_versions` 承载，旧表保留读取。
- `kbit_project_media` 是图片/视频/音频素材；阶段 B 回填为 Artifact v1（kind=image/video/audio）。
- 新拟表名已核对：与现有 `kbit_*` 表无冲突。

## 2. 约定

- MySQL InnoDB，`utf8mb4`，时间 `DATETIME`；`user_id VARCHAR(191)`（与现有表一致）；主键 `BIGINT UNSIGNED AUTO_INCREMENT`。
- 不建物理外键（本地迁移与回滚更稳）；所有关系用逻辑外键 + 索引，服务层校验。
- 所有写操作带 `user_id`（及项目作用域）；所有查询必须带作用域过滤。
- JSON 字段存结构化辅助信息；核心字段仍落列，便于查询与审计。
- 旧接口与旧表保持可读写；新表由功能开关控制启用，形成双读/双写过渡。

## 3. 新增表（DDL 草案）

```sql
-- 3.1 本地目录授权（只读）
CREATE TABLE IF NOT EXISTS kbit_source_grants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  root_path VARCHAR(1024) NOT NULL,
  excludes_json TEXT NULL,
  status ENUM('active','revoked') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_grant_project (project_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.2 设计 Brief（项目条件/假设；版本化；G1）
CREATE TABLE IF NOT EXISTS kbit_design_briefs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  status ENUM('draft','confirmed','locked','superseded') NOT NULL DEFAULT 'draft',
  current_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_design_brief_project (project_id),
  KEY idx_design_brief_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kbit_design_brief_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  brief_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  user_id VARCHAR(191) NOT NULL,
  version INT UNSIGNED NOT NULL,
  content_json JSON NOT NULL,          -- 结构化字段：面积/层数/房间/风格/材料/假设等
  sources_json JSON NULL,              -- 每条字段的来源引用（source/chunk/asset/定位）
  missing_json JSON NULL,              -- 缺项/冲突
  status ENUM('draft','confirmed','locked','superseded') NOT NULL DEFAULT 'draft',
  confirmed_by VARCHAR(191) NULL,
  confirmed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_brief_version (brief_id, version),
  KEY idx_brief_version_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.3 方案方向（G2）
CREATE TABLE IF NOT EXISTS kbit_directions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  brief_version_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  summary TEXT NULL,
  payload_json JSON NULL,              -- 优点/风险/造价区间/假设/空间组织/图示
  status ENUM('proposed','approved','rejected','archived') NOT NULL DEFAULT 'proposed',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_by VARCHAR(191) NULL,
  decided_at DATETIME NULL,
  superseded_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY idx_direction_project (project_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.4 任务依赖 + TaskRun
CREATE TABLE IF NOT EXISTS kbit_task_dependencies (
  task_id BIGINT UNSIGNED NOT NULL,
  depends_on_task_id BIGINT UNSIGNED NOT NULL,
  user_id VARCHAR(191) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (task_id, depends_on_task_id),
  KEY idx_task_dep_target (depends_on_task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kbit_task_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  run_no INT UNSIGNED NOT NULL,
  status ENUM('queued','running','succeeded','failed','cancelled','blocked') NOT NULL DEFAULT 'queued',
  employee_id BIGINT UNSIGNED NULL,
  input_snapshot_json JSON NULL,
  direction_id BIGINT UNSIGNED NULL,
  provider VARCHAR(64) NULL,
  model VARCHAR(128) NULL,
  skill_versions_json JSON NULL,
  output_json JSON NULL,
  error_code VARCHAR(64) NULL,
  error_message VARCHAR(500) NULL,
  idempotency_key VARCHAR(128) NULL,
  cost_json JSON NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_task_run_no (task_id, run_no),
  UNIQUE KEY uniq_task_idem (task_id, idempotency_key),
  KEY idx_run_project_status (project_id, status),
  KEY idx_run_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.5 产物与版本（图/视频/音频/文档/页面/图纸）
CREATE TABLE IF NOT EXISTS kbit_artifacts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('image','video','audio','drawing','html','pptx','text','other') NOT NULL,
  title VARCHAR(200) NOT NULL,
  current_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_artifact_project (project_id, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kbit_artifact_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  artifact_id BIGINT UNSIGNED NOT NULL,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  version INT UNSIGNED NOT NULL,
  task_run_id BIGINT UNSIGNED NULL,
  direction_id BIGINT UNSIGNED NULL,
  file_url VARCHAR(1024) NOT NULL,
  prompt TEXT NULL,
  provider VARCHAR(64) NULL,
  model VARCHAR(128) NULL,
  params_json JSON NULL,
  metadata_json JSON NULL,
  adopted TINYINT(1) NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_artifact_version (artifact_id, version),
  KEY idx_av_project (project_id),
  KEY idx_av_run (task_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kbit_artifact_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  artifact_version_id BIGINT UNSIGNED NOT NULL,
  ref_type ENUM('source_chunk','source_asset','skill_version','direction','task_run','design_brief_version') NOT NULL,
  ref_id VARCHAR(191) NOT NULL,
  note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_artifact_links_av (artifact_version_id),
  KEY idx_artifact_links_ref (ref_type, ref_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.6 审批（G1–G4）
CREATE TABLE IF NOT EXISTS kbit_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NULL,
  gate ENUM('g1','g2','g3','g4','artifact') NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id BIGINT UNSIGNED NOT NULL,
  target_version INT UNSIGNED NULL,
  status ENUM('pending','approved','returned') NOT NULL DEFAULT 'pending',
  comment TEXT NULL,
  reviewer VARCHAR(191) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_review_target (target_type, target_id),
  KEY idx_review_project (project_id, gate, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.7 数据外发同意
CREATE TABLE IF NOT EXISTS kbit_consents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  task_run_id BIGINT UNSIGNED NULL,
  purpose ENUM('chat','vision','image','video','audio','search','skill_extract') NOT NULL,
  scope_summary_json JSON NOT NULL,     -- 将发送什么（字段/片段/文件/图片数量）
  data_summary_json JSON NULL,
  provider VARCHAR(64) NOT NULL,
  model VARCHAR(128) NOT NULL,
  is_free_endpoint TINYINT(1) NOT NULL DEFAULT 0,
  fee_estimate DECIMAL(12,6) NULL,
  currency VARCHAR(8) NULL,
  status ENUM('granted','denied','revoked','expired') NOT NULL DEFAULT 'denied',
  granted_at DATETIME NULL,
  expires_at DATETIME NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_consent_project (project_id, status),
  KEY idx_consent_task (task_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.8 模型调用记录（含回退链）
CREATE TABLE IF NOT EXISTS kbit_model_calls (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NULL,
  task_run_id BIGINT UNSIGNED NULL,
  purpose ENUM('chat','vision','image','video','audio','search','skill_extract') NOT NULL,
  provider VARCHAR(64) NOT NULL,
  model VARCHAR(128) NOT NULL,
  consent_id BIGINT UNSIGNED NULL,
  status ENUM('running','succeeded','failed','blocked') NOT NULL DEFAULT 'running',
  input_summary_json JSON NULL,
  output_ref_json JSON NULL,
  usage_json JSON NULL,
  cost_amount DECIMAL(12,6) NULL,
  cost_currency VARCHAR(8) NULL,
  fallback_of BIGINT UNSIGNED NULL,     -- 从哪次调用回退而来
  error_code VARCHAR(64) NULL,
  error_message VARCHAR(500) NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_modelcall_project (project_id, created_at),
  KEY idx_modelcall_run (task_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.9 审计
CREATE TABLE IF NOT EXISTS kbit_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NULL,
  project_id BIGINT UNSIGNED NULL,
  actor_type ENUM('user','system','agent') NOT NULL DEFAULT 'user',
  actor_id VARCHAR(191) NULL,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) NULL,
  target_id VARCHAR(191) NULL,
  target_version INT UNSIGNED NULL,
  summary VARCHAR(500) NULL,
  detail_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_project (project_id, created_at),
  KEY idx_audit_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.10 交付版本（G3）
CREATE TABLE IF NOT EXISTS kbit_deliverable_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  task_plan_id BIGINT UNSIGNED NULL,
  legacy_deliverable_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  formats_json JSON NULL,
  version INT UNSIGNED NOT NULL,
  status ENUM('draft','final') NOT NULL DEFAULT 'draft',
  manifest_json JSON NULL,             -- 引用哪些 artifact 版本/来源/技能
  file_url VARCHAR(1024) NULL,
  review_id BIGINT UNSIGNED NULL,
  approved_by VARCHAR(191) NULL,
  approved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dv_project (project_id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.11 技能候选/版本（阶段 C 完整启用）
CREATE TABLE IF NOT EXISTS kbit_skill_candidates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NULL,
  name VARCHAR(200) NOT NULL,
  skill_type ENUM('process','text','method','style','rule') NOT NULL,
  content_json JSON NULL,
  source_refs_json JSON NULL,
  scope_json JSON NULL,
  status ENUM('draft','in_review','published','rejected') NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by VARCHAR(191) NULL,
  reviewed_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_skillcand_project (project_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kbit_skill_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  skill_id BIGINT UNSIGNED NOT NULL,   -- 现有 kbit_knowledge_skills.id
  version INT UNSIGNED NOT NULL,
  skill_type ENUM('process','text','method','style','rule') NOT NULL,
  content_json JSON NULL,
  source_refs_json JSON NULL,
  scope_json JSON NULL,
  status ENUM('draft','in_review','published','archived') NOT NULL DEFAULT 'draft',
  review_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_skill_version (skill_id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

## 4. 对现有表的增量修改（ALTER 草案）

> 所有 `ALTER` 先检查列是否存在（迁移脚本内做 information_schema 判断或使用幂等工具），不重复加列。

```sql
-- 4.1 Task（沿用 brief_items）
ALTER TABLE kbit_brief_items
  MODIFY COLUMN status ENUM('todo','queued','running','blocked','review','done','failed','cancelled') NOT NULL DEFAULT 'todo',
  ADD COLUMN direction_id BIGINT UNSIGNED NULL,
  ADD COLUMN stale TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN blocked_reason VARCHAR(255) NULL,
  ADD COLUMN idempotency_key VARCHAR(128) NULL,
  ADD KEY idx_item_direction (direction_id),
  ADD KEY idx_item_plan_status (brief_id, status);

-- 4.2 TaskPlan（沿用 briefs）关联设计 Brief 版本
ALTER TABLE kbit_briefs
  ADD COLUMN design_brief_version_id BIGINT UNSIGNED NULL,
  ADD KEY idx_brief_design_version (design_brief_version_id);

-- 4.3 技能调用记录补充 TaskRun 关联（阶段 C 用）
ALTER TABLE kbit_skill_runs
  ADD COLUMN task_run_id BIGINT UNSIGNED NULL,
  ADD KEY idx_skillrun_run (task_run_id);

-- 4.4 现有项目媒体与 Artifact 关联（可选，便于过渡期双读）
ALTER TABLE kbit_project_media
  ADD COLUMN artifact_version_id BIGINT UNSIGNED NULL,
  ADD KEY idx_media_artifact_version (artifact_version_id);

-- 4.5 交付物旧表兼容（可选；G3 用新表，旧表继续可读）
-- 不强制改 kbit_deliverables；新表以 legacy_deliverable_id 回溯。
```

## 5. 回填映射（草稿）

```sql
-- 示意：TaskPlan 关联设计 Brief：现有项目没有设计 Brief 时先不关联，等 B-02 通过 UI/提取生成后更新。
-- 示意：现有素材 → Artifact v1
INSERT INTO kbit_artifacts (user_id, project_id, kind, title, current_version)
SELECT user_id, project_id,
  CASE operation WHEN 'video' THEN 'video' WHEN 'audio' THEN 'audio' ELSE 'image' END,
  COALESCE(NULLIF(prompt, ''), CONCAT(operation, ' #', id)),
  1
FROM kbit_project_media;

INSERT INTO kbit_artifact_versions (artifact_id, user_id, project_id, version, file_url, prompt, provider, created_at)
SELECT a.id, m.user_id, m.project_id, 1, m.url, m.prompt, m.provider, m.created_at
FROM kbit_project_media m JOIN kbit_artifacts a ON a.id = ...;
```

> 回填脚本实际实施时使用临时映射表 `project_media_id → artifact_id`（避免依赖标题匹配）；媒体与任务输出关联在第一阶段仅作“素材入库/展示”，不强行伪装成完整 TaskRun 溯源。

其他映射：
- 现有 `kbit_brief_items` 数据原地保留为 Task；`job_id` 保留旧媒体 job 兼容；新 TaskRun 只在开关启用且执行时产生。
- `kbit_knowledge_skills` 保留为技能主表；阶段 C 再按其 kind/status 生成 `kbit_skill_versions` v1（kind 映射：style→style；checklist→rule；template→text；fact→method/rule 按内容审定；需人工确认，不自动发布）。
- `kbit_deliverables` 旧数据保留；阶段 B 新生成的交付物同时写旧表（兼容列表）与新 `kbit_deliverable_versions`（G3 真源），开关关闭时仅写旧表。

## 6. 迁移顺序与回滚

1. **准备**：`mysqldump` 备份数据库；备份 `backend/uploads/studio`；记录基线 commit；创建功能分支；冻结部分写入（演示环境可选）。
2. **DDL**：新建表 → 增量 ALTER（幂等判断）→ 索引。
3. **回填**：分批（按项目/时间），记录映射表；迁移日志写入 `kbit_audit_logs` 或迁移日志表。
4. **验证**：抽样对比旧/新读取；关键计数；校验脚本（见 04 测试计划）。
5. **开开关**：按工作包启用（B-01 仅底层；B-02 后 UI Brief；逐步）。
6. **回滚**：关闭功能开关回到旧路径；本次不自动 DROP 新表/新列；仅在用户确认 + 备份后人工清理；改列的 ENUM 回退需谨慎（旧值仍在新枚举内，无需回退枚举值）。
7. **演练**：B-01 完成前必须在测试库做一次“迁移→回滚→再迁移”演练并留输出。

## 7. 自查备注

- 新表名已与现有 `kbit_*` 表核对，无碰撞。
- `kbit_brief_items.status` 为 ENUM，迁移必须包含 MODIFY（见 §4.1）。
- 现有 `kbit_knowledge_skills.kind` 与新五类不同，阶段 C 要写映射并人工审核，不能自动等同。
- 设计 Brief（新）与任务单（旧 `kbit_briefs`）命名冲突已在本草案与总计划术语表中解决；旧 API 不改名，过渡期可加 `/api/task-plans` 别名。
