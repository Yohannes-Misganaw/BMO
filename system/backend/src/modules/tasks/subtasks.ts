import { type Db, type DbClient, withTransaction } from "../../db/pool.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { type Edit, editedLater, judge, type Overwritten, stampAfter } from "../sync/fields.js";
import type { FieldTimes } from "./service.js";

export const MAX_SUBTASKS = 100;

export class SubtaskService {
  constructor(private readonly db: Db) {}

  async add(userId: string, taskId: string, title: string): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const inserted = await tx.query(
        `INSERT INTO subtasks (task_id, title, sort_order, field_times)
         SELECT $1, $2, COALESCE(max(sort_order) + 1, 0), $4::jsonb FROM subtasks WHERE task_id = $1
         HAVING count(*) < $3`,
        [taskId, title, MAX_SUBTASKS, JSON.stringify({ title: { at: new Date().toISOString(), by: null } })],
      );
      if (!inserted.rowCount) throw badRequest(`A task can have at most ${MAX_SUBTASKS} steps`);
      await this.touch(tx, taskId);
    });
  }

  async update(
    userId: string,
    taskId: string,
    subtaskId: string,
    input: { title?: string; isCompleted?: boolean },
  ): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const now = { at: new Date().toISOString(), by: null };
      const stamps: FieldTimes = {
        ...(input.title !== undefined && { title: now }),
        ...(input.isCompleted !== undefined && { isCompleted: now }),
      };
      const result = await tx.query(
        `UPDATE subtasks SET
           title = COALESCE($3, title),
           is_completed = COALESCE($4, is_completed),
           completed_at = CASE
             WHEN $4::boolean IS NULL OR $4 = is_completed THEN completed_at
             WHEN $4 THEN now()
             ELSE NULL
           END,
           field_times = field_times || $5::jsonb
         WHERE task_id = $1 AND subtask_id = $2`,
        [taskId, subtaskId, input.title ?? null, input.isCompleted ?? null, JSON.stringify(stamps)],
      );
      if (!result.rowCount) throw notFound("Step not found");
      await this.touch(tx, taskId);
    });
  }

  async remove(userId: string, taskId: string, subtaskId: string): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const result = await tx.query("DELETE FROM subtasks WHERE task_id = $1 AND subtask_id = $2", [
        taskId,
        subtaskId,
      ]);
      if (!result.rowCount) throw notFound("Step not found");
      await this.touch(tx, taskId);
    });
  }

  async reorder(userId: string, taskId: string, orderedIds: string[]): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const existing = await tx.query<{ subtask_id: string }>("SELECT subtask_id FROM subtasks WHERE task_id = $1", [
        taskId,
      ]);
      const known = new Set(existing.rows.map((r) => r.subtask_id));
      const requested = new Set(orderedIds);
      if (requested.size !== orderedIds.length || requested.size !== known.size || orderedIds.some((id) => !known.has(id))) {
        throw badRequest("The new order must list every step of this task exactly once");
      }
      await tx.query(
        `UPDATE subtasks s SET sort_order = u.ord - 1
         FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id, ord)
         WHERE s.task_id = $1 AND s.subtask_id = u.id`,
        [taskId, orderedIds],
      );
      await this.saveOrderTime(tx, taskId, { at: new Date().toISOString(), by: null });
    });
  }

  async addExisting(userId: string, taskId: string, subtaskId: string, title: string, edit: Edit): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const inserted = await tx.query(
        `INSERT INTO subtasks (task_id, subtask_id, title, sort_order, field_times)
         SELECT $1, $2, $3, COALESCE(max(sort_order) + 1, 0), $5::jsonb FROM subtasks WHERE task_id = $1
         HAVING count(*) < $4
         ON CONFLICT (subtask_id) DO NOTHING`,
        [taskId, subtaskId, title, MAX_SUBTASKS, JSON.stringify({ title: stampAfter(undefined, edit) })],
      );
      if (!inserted.rowCount) {
        const present = await tx.query("SELECT 1 FROM subtasks WHERE task_id = $1 AND subtask_id = $2", [taskId, subtaskId]);
        if (!present.rowCount) throw badRequest(`A task can have at most ${MAX_SUBTASKS} steps`);
      }
      await this.touch(tx, taskId);
    });
  }

  async merge(
    userId: string,
    taskId: string,
    subtaskId: string,
    fields: { title?: string; isCompleted?: boolean },
    edit: Edit,
  ): Promise<Overwritten[] | "gone"> {
    return withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const found = await tx.query<{ title: string; is_completed: boolean; field_times: FieldTimes }>(
        "SELECT title, is_completed, field_times FROM subtasks WHERE task_id = $1 AND subtask_id = $2",
        [taskId, subtaskId],
      );
      const step = found.rows[0];
      if (!step) return "gone";
      const current = { title: step.title, isCompleted: step.is_completed };
      const accepted: { title?: string; isCompleted?: boolean } = {};
      const stamps: FieldTimes = {};
      const lost: Partial<typeof current> = {};
      const accept = <K extends "title" | "isCompleted">(field: K) => {
        const mine = fields[field];
        if (mine === undefined) return;
        const stored = step.field_times[field];
        if (judge(stored, field, edit) !== "loses") {
          accepted[field] = mine;
          stamps[field] = stampAfter(stored, edit);
        } else if (mine !== current[field]) {
          Object.assign(lost, { [field]: mine });
        }
      };
      accept("title");
      accept("isCompleted");
      if (Object.keys(accepted).length) {
        await tx.query(
          `UPDATE subtasks SET
             title = COALESCE($3, title),
             completed_at = CASE WHEN $4::boolean IS NULL OR $4 = is_completed THEN completed_at
                                 WHEN $4 THEN $5::timestamptz END,
             is_completed = COALESCE($4, is_completed),
             field_times = field_times || $6::jsonb
           WHERE task_id = $1 AND subtask_id = $2`,
          [taskId, subtaskId, accepted.title ?? null, accepted.isCompleted ?? null, edit.at, JSON.stringify(stamps)],
        );
        await this.touch(tx, taskId);
      }
      const kept = { ...current, ...accepted };
      return Object.keys(lost).length ? [{ field: "step", winner: "other-device", kept, lost: { ...kept, ...lost } }] : [];
    });
  }

  async removeUnlessEdited(
    userId: string,
    taskId: string,
    subtaskId: string,
    edit: Edit,
  ): Promise<{ keptTitle: string } | null> {
    return withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const found = await tx.query<{ title: string; field_times: FieldTimes }>(
        "SELECT title, field_times FROM subtasks WHERE task_id = $1 AND subtask_id = $2",
        [taskId, subtaskId],
      );
      const step = found.rows[0];
      if (!step) return null;
      if (editedLater(step.field_times, edit)) return { keptTitle: step.title };
      await tx.query("DELETE FROM subtasks WHERE task_id = $1 AND subtask_id = $2", [taskId, subtaskId]);
      await this.touch(tx, taskId);
      return null;
    });
  }

  async anyEditedLater(taskId: string, edit: Edit): Promise<boolean> {
    const steps = await this.db.query<{ field_times: FieldTimes }>("SELECT field_times FROM subtasks WHERE task_id = $1", [
      taskId,
    ]);
    return steps.rows.some((step) => editedLater(step.field_times, { ...edit, seen: {} }));
  }

  async arrange(userId: string, taskId: string, orderedIds: string[], edit: Edit): Promise<Overwritten[]> {
    return withTransaction(this.db, async (tx) => {
      const task = await this.lockTask(tx, userId, taskId);
      const stored = task.field_times.stepOrder;
      if (judge(stored, "stepOrder", edit) === "loses") {
        return [{ field: "stepOrder", winner: "other-device", kept: null, lost: null }];
      }
      await tx.query(
        `UPDATE subtasks s SET sort_order = o.position
         FROM (
           SELECT x.subtask_id,
                  row_number() OVER (ORDER BY u.ord NULLS LAST, x.sort_order, x.created_at) - 1 AS position
           FROM subtasks x LEFT JOIN unnest($2::uuid[]) WITH ORDINALITY AS u(id, ord) ON u.id = x.subtask_id
           WHERE x.task_id = $1
         ) o
         WHERE s.subtask_id = o.subtask_id`,
        [taskId, [...new Set(orderedIds)]],
      );
      await this.saveOrderTime(tx, taskId, stampAfter(stored, edit));
      return [];
    });
  }

  private async lockTask(tx: DbClient, userId: string, taskId: string): Promise<{ field_times: FieldTimes }> {
    const task = await tx.query<{ field_times: FieldTimes }>("SELECT field_times FROM tasks WHERE user_id = $1 AND task_id = $2 FOR UPDATE", [
      userId,
      taskId,
    ]);
    if (!task.rows[0]) throw notFound("Task not found");
    return task.rows[0];
  }

  private async saveOrderTime(tx: DbClient, taskId: string, stepOrder: FieldTimes[string]): Promise<void> {
    await tx.query("UPDATE tasks SET field_times = field_times || $2::jsonb, updated_at = now() WHERE task_id = $1", [
      taskId,
      JSON.stringify({ stepOrder }),
    ]);
  }

  private async touch(tx: DbClient, taskId: string): Promise<void> {
    await tx.query("UPDATE tasks SET updated_at = now() WHERE task_id = $1", [taskId]);
  }
}
