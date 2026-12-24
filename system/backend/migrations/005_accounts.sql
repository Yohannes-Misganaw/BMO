ALTER TABLE users
  ADD COLUMN work_start TIME,
  ADD COLUMN work_end TIME,
  ADD COLUMN avatar BYTEA,
  ADD COLUMN avatar_type VARCHAR(32),
  ADD COLUMN avatar_updated_at TIMESTAMPTZ,
  ADD CONSTRAINT users_work_hours_pair CHECK ((work_start IS NULL) = (work_end IS NULL)),
  ADD CONSTRAINT users_work_hours_order CHECK (work_start IS NULL OR work_start < work_end);

CREATE INDEX users_deletion_idx ON users (deletion_scheduled_at) WHERE deletion_scheduled_at IS NOT NULL;

CREATE TABLE password_reset_tokens (
  token_hash VARCHAR(64) PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (user_id, created_at);

CREATE FUNCTION taps_planning_window(ws TIME, we TIME, work_start TIME, work_end TIME)
RETURNS TABLE (window_start TIME, window_end TIME)
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN fits THEN GREATEST(ws, work_start) ELSE ws END,
         CASE WHEN fits THEN LEAST(we, work_end) ELSE we END
  FROM (SELECT COALESCE(GREATEST(ws, work_start) < LEAST(we, work_end), false) AS fits) f
$$;
