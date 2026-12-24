ALTER TABLE sessions ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE users
  ADD COLUMN last_active_at TIMESTAMPTZ,
  ADD COLUMN suspension_reason VARCHAR(500),
  ADD COLUMN suspended_at TIMESTAMPTZ;

UPDATE users u SET last_active_at = s.at
FROM (SELECT user_id, max(last_active_at) AS at FROM sessions GROUP BY user_id) s
WHERE s.user_id = u.user_id;

CREATE INDEX users_last_active_idx ON users (last_active_at);

CREATE TABLE ai_quota_limits (
  quota_group VARCHAR(32) PRIMARY KEY CHECK (quota_group IN ('parse', 'recommend', 'reminders')),
  daily_limit INTEGER NOT NULL CHECK (daily_limit BETWEEN 0 AND 10000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE admin_actions (
  action_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES users (user_id) ON DELETE SET NULL,
  admin_username VARCHAR(32) NOT NULL,
  action VARCHAR(32) NOT NULL CHECK (action IN ('suspend', 'lift_suspension', 'update_quotas')),
  target_user_id UUID,
  target_username VARCHAR(32),
  reason VARCHAR(500),
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX admin_actions_created_idx ON admin_actions (created_at DESC);
CREATE INDEX admin_actions_target_idx ON admin_actions (target_user_id, created_at DESC);

CREATE TABLE error_logs (
  error_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source VARCHAR(100) NOT NULL,
  message VARCHAR(500) NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1,
  first_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX error_logs_last_idx ON error_logs (last_at DESC);

CREATE TABLE ai_provider_calls (
  call_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation VARCHAR(32) NOT NULL,
  prompt_tokens INTEGER NOT NULL,
  completion_tokens INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_provider_calls_created_idx ON ai_provider_calls (created_at);
CREATE INDEX ai_usage_log_created_idx ON ai_usage_log (created_at);

CREATE TABLE service_heartbeats (
  minute TIMESTAMPTZ PRIMARY KEY
);
