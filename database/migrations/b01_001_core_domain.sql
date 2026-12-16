-- Stage B-01: core domain tables (idempotent: CREATE TABLE IF NOT EXISTS)
-- Run with: node scripts/migrate-b01.js  (handles ALTERs + backfill idempotently)

CREATE TABLE IF NOT EXISTS kbit_schema_migrations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(191) NOT NULL,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note VARCHAR(500) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_migration_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
  content_json JSON NOT NULL,
  sources_json JSON NULL,
  missing_json JSON NULL,
  status ENUM('draft','confirmed','locked','superseded') NOT NULL DEFAULT 'draft',
  confirmed_by VARCHAR(191) NULL,
  confirmed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_brief_version (brief_id, version),
  KEY idx_brief_version_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kbit_directions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  brief_version_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  summary TEXT NULL,
  payload_json JSON NULL,
  status ENUM('proposed','approved','rejected','archived') NOT NULL DEFAULT 'proposed',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_by VARCHAR(191) NULL,
  decided_at DATETIME NULL,
  superseded_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY idx_direction_project (project_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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

CREATE TABLE IF NOT EXISTS kbit_consents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  task_run_id BIGINT UNSIGNED NULL,
  purpose ENUM('chat','vision','image','video','audio','search','skill_extract') NOT NULL,
  scope_summary_json JSON NOT NULL,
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
  fallback_of BIGINT UNSIGNED NULL,
  error_code VARCHAR(64) NULL,
  error_message VARCHAR(500) NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_modelcall_project (project_id, created_at),
  KEY idx_modelcall_run (task_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
  manifest_json JSON NULL,
  file_url VARCHAR(1024) NULL,
  review_id BIGINT UNSIGNED NULL,
  approved_by VARCHAR(191) NULL,
  approved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dv_project (project_id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
  skill_id BIGINT UNSIGNED NOT NULL,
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
