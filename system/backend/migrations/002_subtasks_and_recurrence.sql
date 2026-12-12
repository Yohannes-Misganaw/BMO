ALTER TABLE tasks
  ADD COLUMN series_id UUID,
  ADD COLUMN occurrence_index INTEGER NOT NULL DEFAULT 0 CHECK (occurrence_index >= 0),
  ADD CONSTRAINT tasks_recurrence_needs_due CHECK (recurrence_rule IS NULL OR due_at IS NOT NULL);

CREATE UNIQUE INDEX tasks_series_occurrence_key ON tasks (series_id, occurrence_index) WHERE series_id IS NOT NULL;

ALTER TABLE subtasks
  ADD COLUMN completed_at TIMESTAMPTZ;
