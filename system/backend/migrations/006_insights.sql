CREATE TABLE task_deferrals (
  deferral_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks (task_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  from_due TIMESTAMPTZ NOT NULL,
  to_due TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX task_deferrals_user_idx ON task_deferrals (user_id, created_at);
CREATE INDEX task_deferrals_task_idx ON task_deferrals (task_id);
CREATE INDEX tasks_user_completed_idx ON tasks (user_id, completed_at) WHERE is_completed;

CREATE FUNCTION taps_tasks_log_deferral() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO task_deferrals (task_id, user_id, from_due, to_due)
  VALUES (NEW.task_id, NEW.user_id, OLD.due_at, NEW.due_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER tasks_log_deferral AFTER UPDATE OF due_at ON tasks
  FOR EACH ROW WHEN (NOT OLD.is_completed AND NOT NEW.is_completed AND NEW.due_at > OLD.due_at)
  EXECUTE FUNCTION taps_tasks_log_deferral();

ALTER TABLE tasks ADD COLUMN scored_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX tasks_rescore_idx ON tasks (scored_at) WHERE NOT is_completed AND NOT priority_overridden;

CREATE OR REPLACE FUNCTION taps_tasks_reminder_staleness() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.category_id IS DISTINCT FROM OLD.category_id
     OR NEW.is_completed IS DISTINCT FROM OLD.is_completed
     OR NEW.importance IS DISTINCT FROM OLD.importance
     OR NEW.estimated_minutes IS DISTINCT FROM OLD.estimated_minutes
     OR (NEW.priority_score IS DISTINCT FROM OLD.priority_score
         AND NEW.scored_at IS NOT DISTINCT FROM OLD.scored_at) THEN
    NEW.reminders_planned_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

ALTER TABLE notification_preferences
  ADD COLUMN weekly_review_day SMALLINT NOT NULL DEFAULT 0 CHECK (weekly_review_day BETWEEN 0 AND 6),
  ADD COLUMN weekly_review_time TIME NOT NULL DEFAULT '18:00';

ALTER TABLE recommendations ADD COLUMN read_at TIMESTAMPTZ;
