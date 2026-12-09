CREATE TABLE setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE project (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE target (
  id         INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('url','host','cidr')),
  value      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (project_id, kind, value),
  UNIQUE (id, project_id)
) STRICT;

CREATE TABLE scan (
  id            INTEGER PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  target_id     INTEGER NOT NULL,
  profile       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','running','done','failed','canceled')),
  started_at    TEXT,
  finished_at   TEXT,
  error_message TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (target_id, project_id) REFERENCES target(id, project_id) ON DELETE CASCADE
) STRICT;

CREATE TABLE finding (
  id            INTEGER PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  target_id     INTEGER NOT NULL,
  rule_id       TEXT NOT NULL,
  fingerprint   TEXT NOT NULL,
  severity      INTEGER NOT NULL CHECK (severity BETWEEN 0 AND 4),
  status        TEXT NOT NULL DEFAULT 'open'
                CHECK (status IN ('open','confirmed','false_positive','accepted','fixed')),
  title         TEXT NOT NULL,
  location      TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (project_id, fingerprint),
  FOREIGN KEY (target_id, project_id) REFERENCES target(id, project_id) ON DELETE CASCADE
) STRICT;

CREATE TABLE finding_occurrence (
  id          INTEGER PRIMARY KEY,
  finding_id  INTEGER NOT NULL REFERENCES finding(id) ON DELETE CASCADE,
  scan_id     INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  detail_json TEXT,
  seen_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (scan_id, finding_id)
) STRICT;

CREATE TABLE evidence (
  id            INTEGER PRIMARY KEY,
  occurrence_id INTEGER NOT NULL REFERENCES finding_occurrence(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('http','screenshot','file')),
  storage_path  TEXT NOT NULL,
  sha256        TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX idx_finding_project_id_status ON finding(project_id, status);
CREATE INDEX idx_finding_target_id ON finding(target_id);
CREATE INDEX idx_finding_occurrence_scan_id ON finding_occurrence(scan_id);
CREATE INDEX idx_evidence_occurrence_id ON evidence(occurrence_id);
CREATE INDEX idx_scan_target_id_status ON scan(target_id, status);
