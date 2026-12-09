-- Analytics reads range-scoped creation events and current distributions.
CREATE INDEX IF NOT EXISTS idx_memory_created ON memory(created_at);
CREATE INDEX IF NOT EXISTS idx_exp_created ON experience(t_created);
CREATE INDEX IF NOT EXISTS idx_source_created ON source(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_action_ts ON audit(action, ts);

UPDATE meta SET v = '8' WHERE k = 'schema_version';
