DROP TABLE scan_hint;

CREATE TABLE owner_message (
  id           INTEGER PRIMARY KEY,
  scan_id      INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  node_id      INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  text         TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 1000),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  delivered_at TEXT
) STRICT;

CREATE INDEX idx_owner_message_node_id ON owner_message(node_id);
CREATE INDEX idx_owner_message_scan_id ON owner_message(scan_id);
