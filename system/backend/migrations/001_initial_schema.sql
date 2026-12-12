CREATE TABLE users (
  user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(32) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(100),
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  role VARCHAR(16) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  account_status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
  deletion_scheduled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_username_key ON users (lower(username));
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE sessions (
  session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  refresh_token_hash VARCHAR(128) NOT NULL UNIQUE,
  device_info VARCHAR(255),
  ip_address VARCHAR(64),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE categories (
  category_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  name VARCHAR(50) NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX categories_user_name_key ON categories (user_id, lower(name));

CREATE TABLE tasks (
  task_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories (category_id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  due_at TIMESTAMPTZ,
  estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes > 0),
  importance SMALLINT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  priority_score NUMERIC(5, 2) NOT NULL DEFAULT 0,
  priority_overridden BOOLEAN NOT NULL DEFAULT false,
  category_overridden BOOLEAN NOT NULL DEFAULT false,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  completed_at TIMESTAMPTZ,
  recurrence_rule JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) STORED
);

CREATE INDEX tasks_user_open_priority_idx ON tasks (user_id, is_completed, priority_score DESC);
CREATE INDEX tasks_user_due_idx ON tasks (user_id, due_at);
CREATE INDEX tasks_search_idx ON tasks USING GIN (search_vector);

CREATE TABLE subtasks (
  subtask_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks (task_id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX subtasks_task_id_idx ON subtasks (task_id, sort_order);

CREATE TABLE tags (
  tag_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  name VARCHAR(50) NOT NULL
);

CREATE UNIQUE INDEX tags_user_name_key ON tags (user_id, lower(name));

CREATE TABLE task_tags (
  task_id UUID NOT NULL REFERENCES tasks (task_id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags (tag_id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);

CREATE INDEX task_tags_tag_id_idx ON task_tags (tag_id);

CREATE TABLE reminders (
  reminder_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks (task_id) ON DELETE CASCADE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'delivered', 'snoozed', 'dismissed')),
  snoozed_until TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ
);

CREATE INDEX reminders_due_idx ON reminders (status, scheduled_at);

CREATE TABLE notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES users (user_id) ON DELETE CASCADE,
  window_start TIME NOT NULL DEFAULT '08:00',
  window_end TIME NOT NULL DEFAULT '21:00',
  channels JSONB NOT NULL DEFAULT '{"in_app": true, "push": true, "browser": true}',
  max_daily_reminders INTEGER NOT NULL DEFAULT 10 CHECK (max_daily_reminders >= 0)
);

CREATE TABLE recommendations (
  recommendation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  type VARCHAR(16) NOT NULL CHECK (type IN ('daily', 'weekly')),
  content JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX recommendations_user_type_idx ON recommendations (user_id, type, generated_at DESC);

CREATE TABLE ai_usage_log (
  log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  operation VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_usage_log_user_day_idx ON ai_usage_log (user_id, created_at);
