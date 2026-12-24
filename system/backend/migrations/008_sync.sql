ALTER TABLE tasks
  ADD COLUMN field_times JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN changed_xid XID8 NOT NULL DEFAULT pg_current_xact_id();
CREATE INDEX tasks_user_changed_idx ON tasks (user_id, changed_xid, task_id);

ALTER TABLE subtasks ADD COLUMN field_times JSONB NOT NULL DEFAULT '{}';

CREATE FUNCTION taps_tasks_track_changes() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  field TEXT;
  changed TEXT[] := '{}';
BEGIN
  IF NEW.title IS DISTINCT FROM OLD.title THEN changed := changed || 'title'::text; END IF;
  IF NEW.description IS DISTINCT FROM OLD.description THEN changed := changed || 'description'::text; END IF;
  IF NEW.due_at IS DISTINCT FROM OLD.due_at THEN changed := changed || 'dueAt'::text; END IF;
  IF NEW.estimated_minutes IS DISTINCT FROM OLD.estimated_minutes THEN changed := changed || 'estimatedMinutes'::text; END IF;
  IF NEW.importance IS DISTINCT FROM OLD.importance THEN changed := changed || 'importance'::text; END IF;
  IF NEW.category_id IS DISTINCT FROM OLD.category_id THEN changed := changed || 'categoryId'::text; END IF;
  IF NEW.is_completed IS DISTINCT FROM OLD.is_completed THEN changed := changed || 'isCompleted'::text; END IF;
  IF (NEW.recurrence_rule - 'anchorAt' - 'anchorIndex') IS DISTINCT FROM (OLD.recurrence_rule - 'anchorAt' - 'anchorIndex') THEN
    changed := changed || 'recurrence'::text;
  END IF;
  IF NEW.priority_overridden IS DISTINCT FROM OLD.priority_overridden
     OR (NEW.priority_overridden AND NEW.priority_score IS DISTINCT FROM OLD.priority_score) THEN
    changed := changed || 'priorityScore'::text;
  END IF;

  FOREACH field IN ARRAY changed LOOP
    IF NEW.field_times -> field IS NOT DISTINCT FROM OLD.field_times -> field THEN
      NEW.field_times := NEW.field_times || jsonb_build_object(field, jsonb_build_object('at', now(), 'by', NULL));
    END IF;
  END LOOP;

  IF cardinality(changed) > 0
     OR NEW.field_times IS DISTINCT FROM OLD.field_times
     OR NEW.updated_at IS DISTINCT FROM OLD.updated_at
     OR NEW.priority_score IS DISTINCT FROM OLD.priority_score
     OR NEW.category_overridden IS DISTINCT FROM OLD.category_overridden THEN
    NEW.changed_xid := pg_current_xact_id();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER tasks_track_changes BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION taps_tasks_track_changes();

CREATE TABLE deleted_tasks (
  task_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_xid XID8 NOT NULL DEFAULT pg_current_xact_id()
);
CREATE INDEX deleted_tasks_user_changed_idx ON deleted_tasks (user_id, changed_xid);

CREATE FUNCTION taps_tasks_log_deletion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO deleted_tasks (task_id, user_id, title)
  SELECT OLD.task_id, OLD.user_id, OLD.title
  WHERE EXISTS (SELECT 1 FROM users WHERE user_id = OLD.user_id)
  ON CONFLICT (task_id) DO NOTHING;
  RETURN NULL;
END
$$;

CREATE TRIGGER tasks_log_deletion AFTER DELETE ON tasks
  FOR EACH ROW EXECUTE FUNCTION taps_tasks_log_deletion();

CREATE TABLE sync_operations (
  user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);
CREATE INDEX sync_operations_created_idx ON sync_operations (created_at);

CREATE TABLE ai_task_queue (
  task_id UUID NOT NULL REFERENCES tasks (task_id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('interpret', 'evaluate', 'categorize')),
  source_text VARCHAR(500),
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (task_id, kind),
  CHECK (kind <> 'interpret' OR source_text IS NOT NULL)
);
CREATE INDEX ai_task_queue_due_idx ON ai_task_queue (next_attempt_at);
