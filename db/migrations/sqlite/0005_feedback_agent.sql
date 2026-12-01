-- Record which agent produced a feedback signal. Multi-agent corroboration
-- needs distinct agents, not repeated reports from the same caller.

ALTER TABLE feedback ADD COLUMN agent TEXT NOT NULL DEFAULT '';

UPDATE meta SET v = '5' WHERE k = 'schema_version';
