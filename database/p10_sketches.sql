ALTER TABLE kbit_studio_projects ADD COLUMN sketches_json MEDIUMTEXT NULL;
-- sketches_json: [{ url, name, note, visionText, createdAt }]
