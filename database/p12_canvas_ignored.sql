CREATE TABLE IF NOT EXISTS kbit_canvas_ignored (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  url VARCHAR(1024) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_project_url (project_id, url(255)),
  KEY idx_ignored_user (user_id)
);
