CREATE TABLE llm_usage (
  day               TEXT NOT NULL CHECK (day = date(day)),
  connection        TEXT NOT NULL,
  model             TEXT NOT NULL,
  agent             TEXT NOT NULL CHECK (agent IN ('planner','worker')),
  call_count        INTEGER NOT NULL DEFAULT 0 CHECK (call_count >= 0),
  input_tokens      INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens     INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cache_read_tokens INTEGER NOT NULL DEFAULT 0 CHECK (cache_read_tokens >= 0),
  PRIMARY KEY (day, connection, model, agent)
) STRICT;

INSERT INTO llm_usage (day, connection, model, agent, call_count, input_tokens, output_tokens, cache_read_tokens)
SELECT date(created_at, 'localtime'), '', model, agent, COUNT(*), SUM(input_tokens), SUM(output_tokens), SUM(cache_read_tokens)
FROM agent_message
GROUP BY 1, 3, 4;
