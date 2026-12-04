-- Distinguish the client product from the transport and record the client
-- version for support/debugging. Existing agent values stay untouched; the UI
-- normalizes historical aliases on read.
ALTER TABLE audit ADD COLUMN surface TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE audit ADD COLUMN client_version TEXT;

CREATE INDEX idx_audit_surface ON audit(surface, ts);

UPDATE audit SET surface = 'web' WHERE agent = 'web';
UPDATE audit SET surface = 'system' WHERE agent = 'cold-start';
UPDATE audit SET surface = 'http' WHERE agent = 'http';

UPDATE meta SET v = '7' WHERE k = 'schema_version';
