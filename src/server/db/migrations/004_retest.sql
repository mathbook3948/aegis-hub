ALTER TABLE scan ADD COLUMN retest_of INTEGER REFERENCES node(id) ON DELETE CASCADE;

CREATE INDEX idx_scan_retest_of ON scan(retest_of);
