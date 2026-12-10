ALTER TABLE finding_triage ADD COLUMN retest_id INTEGER REFERENCES node(id) ON DELETE SET NULL;
ALTER TABLE finding_triage ADD COLUMN retest_at TEXT;
