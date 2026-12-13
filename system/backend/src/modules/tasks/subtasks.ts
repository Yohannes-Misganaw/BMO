import { type Db, type DbClient, withTransaction } from "../../db/pool.js";
import { badRequest, notFound } from "../../lib/errors.js";

export const MAX_SUBTASKS = 100;

export class SubtaskService {
  constructor(private readonly db: Db) {}

  async add(userId: string, taskId: string, title: string): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await this.lockTask(tx, userId, taskId);
      const inserted = await tx.query(
        `INSERT INTO subtasks (task_id, title, sort_order)
         SELECT $1, $2, COALESCE(max(sort_order) + 1, 0) FROM subtasks WHERE task_id = $1
         HAVING count(*) < $3`,
        [taskId, title, MAX_SUBTASKS],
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
      const result = await tx.query(
        `UPDATE subtasks SET
           title = COALESCE($3, title),
           is_completed = COALESCE($4, is_completed),
           completed_at = CASE
             WHEN $4::boolean IS NULL OR $4 = is_completed THEN completed_at
             WHEN $4 THEN now()
             ELSE NULL
           END
         WHERE task_id = $1 AND subtask_id = $2`,
        [taskId, subtaskId, input.title ?? null, input.isCompleted ?? null],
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
      await this.touch(tx, taskId);
    });
  }

  private async lockTask(tx: DbClient, userId: string, taskId: string): Promise<void> {
    const task = await tx.query("SELECT 1 FROM tasks WHERE user_id = $1 AND task_id = $2 FOR UPDATE", [
      userId,
      taskId,
    ]);
    if (!task.rowCount) throw notFound("Task not found");
  }

  private async touch(tx: DbClient, taskId: string): Promise<void> {
    await tx.query("UPDATE tasks SET updated_at = now() WHERE task_id = $1", [taskId]);
  }
}
