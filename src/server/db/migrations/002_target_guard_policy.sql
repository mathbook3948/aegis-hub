ALTER TABLE target ADD COLUMN owner_confirmed_at TEXT;
ALTER TABLE target ADD COLUMN rate_per_min INTEGER NOT NULL DEFAULT 60 CHECK (rate_per_min BETWEEN 1 AND 600);
ALTER TABLE target ADD COLUMN max_requests_per_scan INTEGER NOT NULL DEFAULT 1000 CHECK (max_requests_per_scan BETWEEN 1 AND 100000);
ALTER TABLE target ADD COLUMN allow_write_methods INTEGER NOT NULL DEFAULT 0 CHECK (allow_write_methods IN (0, 1));
