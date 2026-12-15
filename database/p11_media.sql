CREATE TABLE IF NOT EXISTS kbit_project_media (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(191) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  url VARCHAR(1024) NOT NULL,
  operation VARCHAR(40) NOT NULL,
  prompt TEXT NULL,
  provider VARCHAR(40) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_project (project_id, created_at)
);
CREATE TABLE IF NOT EXISTS kbit_media_usage (
  user_id VARCHAR(191) NOT NULL,
  day DATE NOT NULL,
  images INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
