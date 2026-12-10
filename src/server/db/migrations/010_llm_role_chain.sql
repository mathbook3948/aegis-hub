CREATE TABLE llm_role_chain (
  role          TEXT NOT NULL CHECK (role IN ('planner','worker','retest')),
  position      INTEGER NOT NULL CHECK (position >= 0),
  connection_id INTEGER NOT NULL REFERENCES llm_connection(id) ON DELETE CASCADE,
  PRIMARY KEY (role, position),
  UNIQUE (role, connection_id)
) STRICT;

CREATE INDEX idx_llm_role_chain_connection_id ON llm_role_chain(connection_id);

INSERT INTO llm_role_chain (role, position, connection_id)
SELECT role, 0, connection_id FROM llm_role;

DROP TABLE llm_role;
