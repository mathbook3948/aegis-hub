CREATE TABLE scan (
  id          INTEGER PRIMARY KEY,
  target_id   INTEGER NOT NULL REFERENCES target(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed','cancelled')),
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  started_at  TEXT,
  finished_at TEXT
) STRICT;

CREATE INDEX idx_scan_target_id ON scan(target_id);

CREATE TABLE node (
  id           INTEGER PRIMARY KEY,
  scan_id      INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('goal','intent','fact','finding')),
  state        TEXT NOT NULL,
  title        TEXT NOT NULL,
  detail       TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (
    (kind = 'goal' AND state IN ('open','met','abandoned')) OR
    (kind = 'intent' AND state IN ('open','running','done','blocked')) OR
    (kind = 'fact' AND state IN ('confirmed','dismissed')) OR
    (kind = 'finding' AND state IN ('confirmed','dismissed'))
  )
) STRICT;

CREATE INDEX idx_node_scan_id_kind ON node(scan_id, kind);

CREATE TABLE edge (
  src_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  dst_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  rel    TEXT NOT NULL CHECK (rel IN ('spawns','yields','proves')),
  PRIMARY KEY (src_id, rel, dst_id),
  CHECK (src_id <> dst_id)
) STRICT;

CREATE INDEX idx_edge_dst_id ON edge(dst_id);

CREATE TABLE attempt (
  id               INTEGER PRIMARY KEY,
  scan_id          INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  node_id          INTEGER REFERENCES node(id) ON DELETE SET NULL,
  tool             TEXT NOT NULL,
  request_json     TEXT NOT NULL CHECK (json_valid(request_json)),
  response_excerpt TEXT NOT NULL DEFAULT '',
  error            TEXT,
  duration_ms      INTEGER NOT NULL,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX idx_attempt_scan_id ON attempt(scan_id);
