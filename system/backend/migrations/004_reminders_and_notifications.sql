ALTER TABLE notification_preferences
  ADD COLUMN max_reminders_per_task INTEGER NOT NULL DEFAULT 2 CHECK (max_reminders_per_task BETWEEN 0 AND 5),
  ADD CONSTRAINT notification_window_order CHECK (window_start < window_end);

CREATE TABLE category_notification_preferences (
  category_id UUID PRIMARY KEY REFERENCES categories (category_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  window_start TIME,
  window_end TIME,
  channels JSONB,
  max_reminders_per_task INTEGER CHECK (max_reminders_per_task BETWEEN 0 AND 5),
  CHECK ((window_start IS NULL) = (window_end IS NULL)),
  CHECK (window_start IS NULL OR window_start < window_end)
);

ALTER TABLE tasks ADD COLUMN reminders_planned_at TIMESTAMPTZ;

ALTER TABLE reminders
  ADD COLUMN user_id UUID REFERENCES users (user_id) ON DELETE CASCADE,
  ADD COLUMN source VARCHAR(16) NOT NULL DEFAULT 'rules' CHECK (source IN ('openai', 'rules')),
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN read_at TIMESTAMPTZ,
  ADD COLUMN delivered_channels JSONB,
  ADD COLUMN push_pending BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN push_cycles INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN push_claimed_until TIMESTAMPTZ,
  ADD COLUMN last_error TEXT,
  ADD COLUMN guidance TEXT,
  ALTER COLUMN message DROP NOT NULL;

UPDATE reminders r SET user_id = t.user_id FROM tasks t WHERE t.task_id = r.task_id;
ALTER TABLE reminders ALTER COLUMN user_id SET NOT NULL;

CREATE INDEX reminders_user_delivered_idx ON reminders (user_id, delivered_at DESC) WHERE status = 'delivered';
CREATE INDEX reminders_push_pending_idx ON reminders (push_pending) WHERE push_pending;
CREATE INDEX tasks_reminders_unplanned_idx ON tasks (due_at)
  WHERE reminders_planned_at IS NULL AND NOT is_completed AND due_at IS NOT NULL;

CREATE TABLE push_devices (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  platform VARCHAR(16) NOT NULL CHECK (platform IN ('android', 'ios', 'macos', 'windows', 'linux')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX push_devices_user_idx ON push_devices (user_id);

CREATE FUNCTION taps_next_in_window(ts TIMESTAMPTZ, tz TEXT, ws TIME, we TIME) RETURNS TIMESTAMPTZ
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN (ts AT TIME ZONE tz)::time >= ws AND (ts AT TIME ZONE tz)::time < we THEN ts
    WHEN (ts AT TIME ZONE tz)::time < ws THEN ((ts AT TIME ZONE tz)::date + ws) AT TIME ZONE tz
    ELSE ((ts AT TIME ZONE tz)::date + 1 + ws) AT TIME ZONE tz
  END
$$;

CREATE FUNCTION taps_prev_in_window(ts TIMESTAMPTZ, tz TEXT, ws TIME, we TIME) RETURNS TIMESTAMPTZ
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN (ts AT TIME ZONE tz)::time >= ws AND (ts AT TIME ZONE tz)::time < we THEN ts
    WHEN (ts AT TIME ZONE tz)::time >= we THEN ((ts AT TIME ZONE tz)::date + we - interval '1 minute') AT TIME ZONE tz
    ELSE ((ts AT TIME ZONE tz)::date - 1 + we - interval '1 minute') AT TIME ZONE tz
  END
$$;

CREATE FUNCTION taps_tasks_reminder_staleness() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.category_id IS DISTINCT FROM OLD.category_id
     OR NEW.is_completed IS DISTINCT FROM OLD.is_completed
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.importance IS DISTINCT FROM OLD.importance
     OR NEW.estimated_minutes IS DISTINCT FROM OLD.estimated_minutes
     OR NEW.priority_score IS DISTINCT FROM OLD.priority_score THEN
    NEW.reminders_planned_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER tasks_reminder_staleness BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION taps_tasks_reminder_staleness();

CREATE FUNCTION taps_tasks_cancel_reminders() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM reminders WHERE task_id = NEW.task_id AND status IN ('scheduled', 'snoozed');
  RETURN NULL;
END
$$;

CREATE TRIGGER tasks_cancel_reminders AFTER UPDATE OF is_completed, due_at ON tasks
  FOR EACH ROW WHEN ((NEW.is_completed AND NOT OLD.is_completed) OR NEW.due_at IS DISTINCT FROM OLD.due_at)
  EXECUTE FUNCTION taps_tasks_cancel_reminders();
