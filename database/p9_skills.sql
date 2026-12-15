ALTER TABLE kbit_knowledge_skills
  ADD COLUMN trigger_kind VARCHAR(40) NULL,
  ADD COLUMN role_key VARCHAR(40) NULL,
  ADD COLUMN rules_json TEXT NULL,
  ADD COLUMN procedure_json TEXT NULL,
  ADD COLUMN tools_json TEXT NULL,
  ADD COLUMN examples_json TEXT NULL,
  ADD COLUMN source_refs TEXT NULL,
  ADD COLUMN status ENUM('draft','published','archived') NOT NULL DEFAULT 'published',
  ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN usage_count INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pass_count INT UNSIGNED NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS kbit_skill_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  skill_id BIGINT UNSIGNED NOT NULL,
  task_kind VARCHAR(40) NULL,
  result ENUM('pass','fail') NOT NULL,
  detail VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_skill (skill_id, created_at),
  KEY idx_user (user_id, created_at)
);
