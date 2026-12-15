ALTER TABLE kbit_briefs
  ADD COLUMN direction_status ENUM('none','proposed','approved') NOT NULL DEFAULT 'none',
  ADD COLUMN direction_text MEDIUMTEXT NULL;
