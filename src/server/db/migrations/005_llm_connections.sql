CREATE TABLE llm_connection (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  provider       TEXT NOT NULL,
  model          TEXT NOT NULL DEFAULT '',
  base_url       TEXT NOT NULL DEFAULT '',
  api_key        TEXT,
  key_hint       TEXT,
  temperature    REAL CHECK (temperature IS NULL OR (temperature >= 0 AND temperature <= 2)),
  max_tokens     INTEGER CHECK (max_tokens IS NULL OR max_tokens > 0),
  context_window INTEGER CHECK (context_window IS NULL OR context_window > 0),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE llm_role (
  role          TEXT PRIMARY KEY CHECK (role IN ('planner','worker')),
  connection_id INTEGER NOT NULL REFERENCES llm_connection(id) ON DELETE CASCADE
) STRICT;

CREATE INDEX idx_llm_role_connection_id ON llm_role(connection_id);

INSERT INTO llm_connection (name, provider, model, base_url, api_key, key_hint)
SELECT
  p.value,
  p.value,
  COALESCE(
    (SELECT value FROM setting WHERE key = CASE WHEN p.value = 'openai-compatible' THEN 'llm.custom.model' ELSE 'llm.model' END),
    ''
  ),
  CASE WHEN p.value = 'openai-compatible' THEN COALESCE((SELECT value FROM setting WHERE key = 'llm.custom.baseUrl'), '') ELSE '' END,
  (SELECT value FROM setting WHERE key = 'llm.key.' || p.value),
  (SELECT value FROM setting WHERE key = 'llm.keyhint.' || p.value)
FROM setting p
WHERE p.key = 'llm.provider';

INSERT INTO llm_connection (name, provider, model, base_url, api_key, key_hint)
SELECT
  substr(k.key, 9),
  substr(k.key, 9),
  CASE WHEN substr(k.key, 9) = 'openai-compatible' THEN COALESCE((SELECT value FROM setting WHERE key = 'llm.custom.model'), '') ELSE '' END,
  CASE WHEN substr(k.key, 9) = 'openai-compatible' THEN COALESCE((SELECT value FROM setting WHERE key = 'llm.custom.baseUrl'), '') ELSE '' END,
  k.value,
  (SELECT value FROM setting WHERE key = 'llm.keyhint.' || substr(k.key, 9))
FROM setting k
WHERE k.key LIKE 'llm.key.%'
  AND substr(k.key, 9) NOT IN (SELECT provider FROM llm_connection)
ORDER BY k.key;

INSERT INTO llm_role (role, connection_id)
SELECT r.role, c.id
FROM (SELECT 'planner' AS role UNION ALL SELECT 'worker') r
JOIN (SELECT min(id) AS id FROM llm_connection) c ON c.id IS NOT NULL;

DELETE FROM setting WHERE key LIKE 'llm.%';
