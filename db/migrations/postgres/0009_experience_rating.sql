-- Independent quality ratings for experiences (0.0-10.0, stored as tenths).

ALTER TABLE experience ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE experience ADD COLUMN rating_sum_tenths INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS experience_rating (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  experience_id BIGINT NOT NULL REFERENCES experience(id) ON DELETE CASCADE,
  owner_uid     TEXT   NOT NULL,
  agent         TEXT   NOT NULL,
  actor_id      BIGINT REFERENCES app_user(id),
  score_tenths  INTEGER NOT NULL CHECK (score_tenths BETWEEN 0 AND 100),
  note          TEXT,
  created_at    BIGINT NOT NULL,
  updated_at    BIGINT NOT NULL,
  UNIQUE (experience_id, agent)
);
CREATE INDEX IF NOT EXISTS idx_experience_rating_experience
  ON experience_rating(experience_id, updated_at DESC);

UPDATE meta SET v = '9' WHERE k = 'schema_version';
