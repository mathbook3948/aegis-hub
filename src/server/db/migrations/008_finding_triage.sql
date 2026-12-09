CREATE TABLE finding_triage (
  node_id    INTEGER PRIMARY KEY REFERENCES node(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','fixed','accepted','false_positive')),
  severity   TEXT CHECK (severity IS NULL OR severity IN ('critical','high','medium','low','info')),
  note       TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

INSERT INTO finding_triage (node_id, status)
SELECT id, 'false_positive' FROM node WHERE kind = 'finding' AND state = 'dismissed';
