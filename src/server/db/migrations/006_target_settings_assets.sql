ALTER TABLE target ADD COLUMN excluded_paths_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(excluded_paths_json) AND json_type(excluded_paths_json) = 'array');
ALTER TABLE target ADD COLUMN note TEXT NOT NULL DEFAULT '';

CREATE TABLE asset (
  id         INTEGER PRIMARY KEY,
  target_id  INTEGER NOT NULL REFERENCES target(id) ON DELETE CASCADE,
  scan_id    INTEGER REFERENCES scan(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('port','url','tls')),
  key        TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail_json)),
  first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (target_id, kind, key)
) STRICT;

CREATE INDEX idx_asset_scan_id ON asset(scan_id);
