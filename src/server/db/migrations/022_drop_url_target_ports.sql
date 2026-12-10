DELETE FROM asset
WHERE kind = 'port'
  AND target_id IN (SELECT id FROM target WHERE kind = 'url');
