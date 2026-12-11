CREATE TABLE intent_topic (
  id         INTEGER PRIMARY KEY,
  scan_id    INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  summary    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX idx_intent_topic_scan_id ON intent_topic(scan_id);

CREATE TABLE intent_topic_member (
  node_id  INTEGER PRIMARY KEY REFERENCES node(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES intent_topic(id) ON DELETE CASCADE
) STRICT;

CREATE INDEX idx_intent_topic_member_topic_id ON intent_topic_member(topic_id);
