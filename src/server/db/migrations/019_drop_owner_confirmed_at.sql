DELETE FROM target WHERE owner_confirmed_at IS NULL;
ALTER TABLE target DROP COLUMN owner_confirmed_at;
