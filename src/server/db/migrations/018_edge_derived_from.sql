CREATE TABLE edge_new (
  src_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  dst_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  rel    TEXT NOT NULL CHECK (rel IN ('spawns','derived_from','yields','proves')),
  PRIMARY KEY (src_id, rel, dst_id),
  CHECK (src_id <> dst_id)
) STRICT;

INSERT INTO edge_new (src_id, dst_id, rel)
SELECT e.src_id, e.dst_id,
  CASE WHEN e.rel = 'spawns' AND (SELECT kind FROM node WHERE id = e.src_id) IN ('intent','finding') THEN 'derived_from' ELSE e.rel END
FROM edge e;

DROP TABLE edge;
ALTER TABLE edge_new RENAME TO edge;
CREATE INDEX idx_edge_dst_id ON edge(dst_id);
