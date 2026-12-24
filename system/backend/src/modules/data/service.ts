import { randomUUID } from "node:crypto";
import { type Db, type Queryable, withTransaction } from "../../db/pool.js";
import { deadlineOnlyPriority } from "../tasks/priority.js";
import { anchoredRule } from "../tasks/recurrence.js";
import type { TaskService } from "../tasks/service.js";
import { type ExportedTask, type ImportedTask, toExportedTask } from "./format.js";

const EXPORT_PAGE = 500;
const PREVIEW_LIMIT = 50;

export type ImportPreview = {
  total: number;
  tasks: { title: string; dueAt: string | null; category: string; isCompleted: boolean; steps: number }[];
  newCategories: string[];
};

type CategoryRow = { category_id: string; name: string; is_default: boolean };

export class DataService {
  constructor(
    private readonly db: Db,
    private readonly tasks: TaskService,
  ) {}

  async export(userId: string): Promise<ExportedTask[]> {
    const ids = await this.db.query<{ task_id: string }>(
      "SELECT task_id FROM tasks WHERE user_id = $1 ORDER BY created_at, task_id",
      [userId],
    );
    const exported: ExportedTask[] = [];
    const seriesKeys = new Map<string, number>();
    for (let start = 0; start < ids.rows.length; start += EXPORT_PAGE) {
      const page = ids.rows.slice(start, start + EXPORT_PAGE).map((r) => r.task_id);
      const found = await this.tasks.getMany(userId, page);
      for (const id of page) {
        const task = found.get(id);
        if (!task) continue;
        if (task.seriesId && !seriesKeys.has(task.seriesId)) seriesKeys.set(task.seriesId, seriesKeys.size + 1);
        exported.push(toExportedTask(task, task.seriesId ? seriesKeys.get(task.seriesId)! : null));
      }
    }
    return exported;
  }

  async preview(userId: string, tasks: ImportedTask[]): Promise<ImportPreview> {
    const { fallback, byName } = await this.categories(this.db, userId);
    return {
      total: tasks.length,
      tasks: tasks.slice(0, PREVIEW_LIMIT).map((t) => ({
        title: t.title,
        dueAt: t.dueAt ?? null,
        category: t.category ? (byName.get(t.category.toLowerCase())?.name ?? t.category) : fallback.name,
        isCompleted: t.isCompleted ?? false,
        steps: t.subtasks?.length ?? 0,
      })),
      newCategories: missingCategories(tasks, byName),
    };
  }

  async import(userId: string, tasks: ImportedTask[]): Promise<number> {
    if (!tasks.length) return 0;
    const now = new Date();
    return withTransaction(this.db, async (tx) => {
      await tx.query("SELECT 1 FROM users WHERE user_id = $1 FOR UPDATE", [userId]);
      const known = await this.categories(tx, userId);
      await tx.query("INSERT INTO categories (user_id, name) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [
        userId,
        missingCategories(tasks, known.byName),
      ]);
      const saved = await tx.query<CategoryRow>("SELECT category_id, name, is_default FROM categories WHERE user_id = $1", [
        userId,
      ]);
      const categoryIds = new Map(saved.rows.map((c) => [c.name.toLowerCase(), c.category_id]));

      const withIds = tasks.map((task) => ({ id: randomUUID(), task }));
      const placeInSeries = seriesAllocator();
      const rows = withIds.map(({ id, task }) => {
        const place = placeInSeries(id, task);
        const dueAt = task.dueAt ? new Date(task.dueAt) : null;
        const done = task.isCompleted ?? false;
        return {
          task_id: id,
          category_id: (task.category && categoryIds.get(task.category.toLowerCase())) || known.fallback.category_id,
          title: task.title,
          description: task.description ?? null,
          due_at: task.dueAt ?? null,
          estimated_minutes: task.estimatedMinutes ?? null,
          importance: task.importance ?? 3,
          priority_score: task.priorityScore ?? deadlineOnlyPriority(dueAt, now),
          priority_overridden: task.priorityOverridden ?? false,
          is_completed: done,
          completed_at: done ? (task.completedAt ?? now.toISOString()) : null,
          recurrence_rule: task.recurrence && dueAt ? anchoredRule(task.recurrence, dueAt, place.occurrence) : null,
          series_id: place.seriesId,
          occurrence_index: place.occurrence,
          created_at: task.createdAt ?? now.toISOString(),
          scored_at: task.priorityScore == null ? new Date(0).toISOString() : now.toISOString(),
        };
      });
      await tx.query(
        `INSERT INTO tasks (task_id, user_id, category_id, title, description, due_at, estimated_minutes, importance,
                            priority_score, priority_overridden, is_completed, completed_at, recurrence_rule, series_id,
                            occurrence_index, created_at, scored_at)
         SELECT task_id, $1, category_id, title, description, due_at, estimated_minutes, importance, priority_score,
                priority_overridden, is_completed, completed_at, recurrence_rule, series_id, occurrence_index,
                created_at, scored_at
         FROM jsonb_to_recordset($2::jsonb) AS r(
           task_id uuid, category_id uuid, title text, description text, due_at timestamptz, estimated_minutes int,
           importance smallint, priority_score numeric, priority_overridden boolean, is_completed boolean,
           completed_at timestamptz, recurrence_rule jsonb, series_id uuid, occurrence_index int,
           created_at timestamptz, scored_at timestamptz)`,
        [userId, JSON.stringify(rows)],
      );

      const steps = withIds.flatMap(({ id, task }) =>
        (task.subtasks ?? []).map((step, index) => ({
          task_id: id,
          title: step.title,
          is_completed: step.isCompleted ?? false,
          completed_at: step.isCompleted ? (step.completedAt ?? now.toISOString()) : null,
          sort_order: index,
        })),
      );
      await tx.query(
        `INSERT INTO subtasks (task_id, title, is_completed, completed_at, sort_order)
         SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(
           task_id uuid, title text, is_completed boolean, completed_at timestamptz, sort_order int)`,
        [JSON.stringify(steps)],
      );

      const tags = withIds.flatMap(({ id, task }) =>
        (task.tags ?? []).map((name) => ({ task_id: id, name: name.replace(/^#/, "") })).filter((t) => t.name),
      );
      await tx.query(
        `INSERT INTO tags (user_id, name)
         SELECT DISTINCT ON (lower(name)) $1::uuid, name FROM jsonb_to_recordset($2::jsonb) AS r(name text)
         ON CONFLICT DO NOTHING`,
        [userId, JSON.stringify(tags)],
      );
      await tx.query(
        `INSERT INTO task_tags (task_id, tag_id)
         SELECT DISTINCT r.task_id, tg.tag_id FROM jsonb_to_recordset($2::jsonb) AS r(task_id uuid, name text)
         JOIN tags tg ON tg.user_id = $1 AND lower(tg.name) = lower(r.name)`,
        [userId, JSON.stringify(tags)],
      );
      return rows.length;
    });
  }

  private async categories(
    q: Queryable,
    userId: string,
  ): Promise<{ fallback: CategoryRow; byName: Map<string, CategoryRow> }> {
    const result = await q.query<CategoryRow>(
      `SELECT category_id, name, is_default FROM categories WHERE user_id = $1
       ORDER BY (is_default AND name = 'Personal') DESC, is_default DESC, created_at`,
      [userId],
    );
    return { fallback: result.rows[0]!, byName: new Map(result.rows.map((c) => [c.name.toLowerCase(), c])) };
  }
}

function seriesAllocator(): (taskId: string, task: ImportedTask) => { seriesId: string | null; occurrence: number } {
  const ids = new Map<number, string>();
  const taken = new Set<string>();
  return (taskId, { series, recurrence }) => {
    const slot = series && `${series.key}:${series.occurrence}`;
    if (!series || !slot || taken.has(slot)) return { seriesId: recurrence ? taskId : null, occurrence: 0 };
    taken.add(slot);
    if (!ids.has(series.key)) ids.set(series.key, randomUUID());
    return { seriesId: ids.get(series.key)!, occurrence: series.occurrence };
  };
}

function missingCategories(tasks: ImportedTask[], byName: Map<string, CategoryRow>): string[] {
  const missing = new Map<string, string>();
  for (const { category } of tasks) {
    const key = category?.toLowerCase();
    if (category && key && !byName.has(key) && !missing.has(key)) missing.set(key, category);
  }
  return [...missing.values()];
}
