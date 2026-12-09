ALTER TABLE scan ADD COLUMN paused_at TEXT;

CREATE TABLE agent_message (
  id                INTEGER PRIMARY KEY,
  scan_id           INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  node_id           INTEGER REFERENCES node(id) ON DELETE CASCADE,
  agent             TEXT NOT NULL CHECK (agent IN ('planner','worker')),
  model             TEXT NOT NULL,
  text              TEXT NOT NULL DEFAULT '',
  tool_calls_json   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tool_calls_json) AND json_type(tool_calls_json) = 'array'),
  stop_reason       TEXT NOT NULL,
  input_tokens      INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens     INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cache_read_tokens INTEGER NOT NULL DEFAULT 0 CHECK (cache_read_tokens >= 0),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX idx_agent_message_scan_id_node_id ON agent_message(scan_id, node_id);
