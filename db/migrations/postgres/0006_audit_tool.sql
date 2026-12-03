-- Record which MCP tool produced an audit row. Without it, an agent's
-- mem_get is indistinguishable from a Web UI detail view that reaches the
-- same core method, so per-tool adoption cannot be measured.

ALTER TABLE audit ADD COLUMN tool TEXT NOT NULL DEFAULT '';

UPDATE meta SET v = '6' WHERE k = 'schema_version';
