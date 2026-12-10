CREATE TABLE scan_run (
  id          INTEGER PRIMARY KEY,
  scan_id     INTEGER NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed','cancelled')),
  error       TEXT,
  started_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
) STRICT;

CREATE INDEX idx_scan_run_scan_id ON scan_run(scan_id);

CREATE TEMP TABLE scan_keep AS
SELECT s.id AS old_id, (SELECT MAX(k.id) FROM scan k WHERE k.target_id = s.target_id) AS new_id FROM scan s;

INSERT INTO scan_run (scan_id, status, error, started_at, finished_at)
SELECT k.new_id, CASE s.status WHEN 'queued' THEN 'failed' ELSE s.status END, s.error,
       COALESCE(s.started_at, s.created_at), s.finished_at
FROM scan s JOIN scan_keep k ON k.old_id = s.id
ORDER BY COALESCE(s.started_at, s.created_at), s.id;

UPDATE node SET state = 'blocked' WHERE kind = 'intent' AND state = 'running';

UPDATE node SET payload_json = json_set(payload_json, '$.verdict', json_object(
  'result', CASE WHEN EXISTS (SELECT 1 FROM node f WHERE f.scan_id = node.scan_id AND f.kind = 'finding') THEN 'reproduced' ELSE 'not_reproduced' END,
  'steps', '', 'evidence', ''))
WHERE kind = 'intent' AND state = 'done'
  AND scan_id IN (SELECT id FROM scan WHERE retest_of IS NOT NULL)
  AND (EXISTS (SELECT 1 FROM node f WHERE f.scan_id = node.scan_id AND f.kind = 'finding')
    OR EXISTS (SELECT 1 FROM attempt a WHERE a.scan_id = node.scan_id AND a.error IS NULL));

DELETE FROM node WHERE kind = 'finding' AND scan_id IN (SELECT id FROM scan WHERE retest_of IS NOT NULL);

UPDATE node SET scan_id = (SELECT new_id FROM scan_keep WHERE old_id = node.scan_id);
UPDATE attempt SET scan_id = (SELECT new_id FROM scan_keep WHERE old_id = attempt.scan_id);
UPDATE agent_message SET scan_id = (SELECT new_id FROM scan_keep WHERE old_id = agent_message.scan_id);
UPDATE owner_message SET scan_id = (SELECT new_id FROM scan_keep WHERE old_id = owner_message.scan_id);
UPDATE asset SET scan_id = (SELECT new_id FROM scan_keep WHERE old_id = asset.scan_id) WHERE scan_id IS NOT NULL;

UPDATE node SET payload_json = json_remove(json_set(payload_json, '$.verifies', json_extract(payload_json, '$.retestOf')), '$.retestOf')
WHERE kind = 'intent' AND json_extract(payload_json, '$.retestOf') IS NOT NULL;

CREATE TEMP TABLE goal_keep AS
SELECT g.id AS old_id, (SELECT MIN(k.id) FROM node k WHERE k.scan_id = g.scan_id AND k.kind = 'goal') AS new_id
FROM node g WHERE g.kind = 'goal';

UPDATE OR IGNORE edge SET src_id = (SELECT new_id FROM goal_keep WHERE old_id = edge.src_id)
WHERE src_id IN (SELECT old_id FROM goal_keep WHERE old_id <> new_id);
UPDATE OR IGNORE edge SET dst_id = (SELECT new_id FROM goal_keep WHERE old_id = edge.dst_id)
WHERE dst_id IN (SELECT old_id FROM goal_keep WHERE old_id <> new_id);
DELETE FROM node WHERE id IN (SELECT old_id FROM goal_keep WHERE old_id <> new_id);

UPDATE node SET state = 'open', payload_json = json_remove(payload_json, '$.label') WHERE kind = 'goal' AND json_extract(payload_json, '$.label.code') = 'scan.retest_goal';
UPDATE node SET state = 'open' WHERE kind = 'goal';
UPDATE node SET payload_json = json_set(payload_json, '$.label.code', 'scan.verify_intent')
WHERE kind = 'intent' AND json_extract(payload_json, '$.label.code') = 'scan.retest_intent';

DROP INDEX idx_scan_retest_of;
UPDATE scan SET retest_of = NULL;
DELETE FROM scan WHERE id NOT IN (SELECT new_id FROM scan_keep);
ALTER TABLE scan DROP COLUMN retest_of;

DROP TABLE scan_keep;
DROP TABLE goal_keep;

DROP INDEX idx_scan_target_id;
CREATE UNIQUE INDEX idx_scan_target_id ON scan(target_id);
