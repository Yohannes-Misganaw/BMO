import { type Db, type Queryable, withTransaction } from "../../db/pool.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { type AiClient, AiUnavailableError } from "../ai/client.js";
import { deadlineOnlyPriority } from "./priority.js";

export type TaskDto = {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  priorityScore: number;
  priorityOverridden: boolean;
  categoryId: string;
  categoryName: string;
  categoryOverridden: boolean;
  isCompleted: boolean;
  completedAt: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

type TaskRow = {
  task_id: string;
  title: string;
  description: string | null;
  due_at: Date | null;
  estimated_minutes: number | null;
  importance: number;
  priority_score: string;
  priority_overridden: boolean;
  category_id: string;
  category_name: string;
  category_overridden: boolean;
  is_completed: boolean;
  completed_at: Date | null;
  tags: string[];
  created_at: Date;
  updated_at: Date;
};

export type TaskView = "today" | "upcoming" | "overdue" | "all";
export type TaskSort = "priority" | "due" | "created" | "title";

export type ListFilters = {
  view: TaskView;
  categoryId?: string;
  tag?: string;
  completed?: boolean;
  minPriority?: number;
  dueFrom?: Date;
  dueTo?: Date;
  q?: string;
  sort?: TaskSort;
  order?: "asc" | "desc";
  limit: number;
  offset: number;
};

export type CreateTaskInput = {
  title: string;
  description?: string | null;
  dueAt?: Date | null;
  estimatedMinutes?: number | null;
  importance?: number;
  categoryId?: string;
  priorityScore?: number;
  tags?: string[];
};

export type UpdateTaskInput = Partial<Omit<CreateTaskInput, "priorityScore">> & {
  priorityScore?: number | null;
  isCompleted?: boolean;
};

const TASK_SELECT = `
  SELECT t.task_id, t.title, t.description, t.due_at, t.estimated_minutes, t.importance, t.priority_score,
         t.priority_overridden, t.category_id, c.name AS category_name, t.category_overridden, t.is_completed,
         t.completed_at, t.created_at, t.updated_at,
         COALESCE(array_agg(tg.name ORDER BY lower(tg.name)) FILTER (WHERE tg.tag_id IS NOT NULL), '{}') AS tags
  FROM tasks t
  JOIN categories c ON c.category_id = t.category_id
  LEFT JOIN task_tags tt ON tt.task_id = t.task_id
  LEFT JOIN tags tg ON tg.tag_id = tt.tag_id`;

const TASK_GROUP_BY = "GROUP BY t.task_id, c.name";

const SORT_COLUMNS: Record<TaskSort, string> = {
  priority: "t.priority_score",
  due: "t.due_at",
  created: "t.created_at",
  title: "lower(t.title)",
};

function toDto(row: TaskRow): TaskDto {
  return {
    id: row.task_id,
    title: row.title,
    description: row.description,
    dueAt: row.due_at?.toISOString() ?? null,
    estimatedMinutes: row.estimated_minutes,
    importance: row.importance,
    priorityScore: Number(row.priority_score),
    priorityOverridden: row.priority_overridden,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryOverridden: row.category_overridden,
    isCompleted: row.is_completed,
    completedAt: row.completed_at?.toISOString() ?? null,
    tags: row.tags,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function normalizeTags(tags: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of tags) {
    const name = raw.trim().replace(/^#/, "");
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()];
}

export class TaskService {
  constructor(
    private readonly db: Db,
    private readonly ai: AiClient,
  ) {}

  async list(userId: string, timezone: string, filters: ListFilters): Promise<{ tasks: TaskDto[]; total: number }> {
    const params: unknown[] = [userId];
    const where: string[] = ["t.user_id = $1"];
    const param = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const startOfToday = () => `(date_trunc('day', now() AT TIME ZONE ${param(timezone)}) AT TIME ZONE $${params.length})`;

    if (filters.view === "today") {
      where.push("t.is_completed = false", `t.due_at < ${startOfToday()} + interval '1 day'`);
    } else if (filters.view === "upcoming") {
      const start = startOfToday();
      where.push(
        "t.is_completed = false",
        `t.due_at >= ${start} + interval '1 day'`,
        `t.due_at < ${start} + interval '8 days'`,
      );
    } else if (filters.view === "overdue") {
      where.push("t.is_completed = false", "t.due_at < now()");
    }

    if (filters.categoryId) where.push(`t.category_id = ${param(filters.categoryId)}`);
    if (filters.completed !== undefined) where.push(`t.is_completed = ${param(filters.completed)}`);
    if (filters.minPriority !== undefined) where.push(`t.priority_score >= ${param(filters.minPriority)}`);
    if (filters.dueFrom) where.push(`t.due_at >= ${param(filters.dueFrom)}`);
    if (filters.dueTo) where.push(`t.due_at <= ${param(filters.dueTo)}`);
    if (filters.tag) {
      where.push(
        `EXISTS (SELECT 1 FROM task_tags ftt JOIN tags ftg ON ftg.tag_id = ftt.tag_id
                 WHERE ftt.task_id = t.task_id AND lower(ftg.name) = lower(${param(filters.tag)}))`,
      );
    }

    let rankExpr: string | null = null;
    if (filters.q) {
      const q = param(filters.q);
      const like = param(`%${filters.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
      where.push(
        `(t.search_vector @@ websearch_to_tsquery('english', ${q})
          OR EXISTS (SELECT 1 FROM task_tags stt JOIN tags stg ON stg.tag_id = stt.tag_id
                     WHERE stt.task_id = t.task_id AND stg.name ILIKE ${like}))`,
      );
      rankExpr = `ts_rank(t.search_vector, websearch_to_tsquery('english', ${q}))`;
    }

    const whereSql = where.join(" AND ");
    let orderSql: string;
    if (filters.sort) {
      const direction = filters.order ?? (filters.sort === "priority" ? "desc" : "asc");
      orderSql = `${SORT_COLUMNS[filters.sort]} ${direction === "asc" ? "ASC" : "DESC"} NULLS LAST`;
    } else if (rankExpr) {
      orderSql = `${rankExpr} DESC`;
    } else {
      orderSql = "t.is_completed ASC, t.priority_score DESC";
    }

    const countResult = await this.db.query<{ total: string }>(
      `SELECT count(*) AS total FROM tasks t WHERE ${whereSql}`,
      params,
    );
    const limit = param(filters.limit);
    const offset = param(filters.offset);
    const rows = await this.db.query<TaskRow>(
      `${TASK_SELECT} WHERE ${whereSql} ${TASK_GROUP_BY}
       ORDER BY ${orderSql}, t.created_at DESC, t.task_id LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return { tasks: rows.rows.map(toDto), total: Number(countResult.rows[0]?.total ?? 0) };
  }

  async get(userId: string, taskId: string): Promise<TaskDto> {
    return toDto(await this.fetchRow(this.db, userId, taskId));
  }

  async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
    const category = input.categoryId
      ? await this.requireCategory(userId, input.categoryId)
      : await this.defaultCategory(userId);
    const importance = input.importance ?? 3;
    const dueAt = input.dueAt ?? null;
    const estimatedMinutes = input.estimatedMinutes ?? null;
    const overridden = input.priorityScore !== undefined;
    const score = overridden
      ? input.priorityScore!
      : await this.computePriority(userId, { importance, dueAt, estimatedMinutes, category });

    return withTransaction(this.db, async (tx) => {
      const inserted = await tx.query<{ task_id: string }>(
        `INSERT INTO tasks (user_id, category_id, title, description, due_at, estimated_minutes, importance,
                            priority_score, priority_overridden)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING task_id`,
        [userId, category.id, input.title, input.description ?? null, dueAt, estimatedMinutes, importance, score, overridden],
      );
      const taskId = inserted.rows[0]!.task_id;
      if (input.tags?.length) await this.replaceTags(tx, userId, taskId, input.tags);
      return toDto(await this.fetchRow(tx, userId, taskId));
    });
  }

  async update(userId: string, taskId: string, input: UpdateTaskInput): Promise<TaskDto> {
    const current = await this.fetchRow(this.db, userId, taskId);
    const category =
      input.categoryId && input.categoryId !== current.category_id
        ? await this.requireCategory(userId, input.categoryId)
        : { id: current.category_id, name: current.category_name };

    const sets: string[] = [];
    const params: unknown[] = [userId, taskId];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    if (input.title !== undefined) set("title", input.title);
    if (input.description !== undefined) set("description", input.description);
    if (input.dueAt !== undefined) set("due_at", input.dueAt);
    if (input.estimatedMinutes !== undefined) set("estimated_minutes", input.estimatedMinutes);
    if (input.importance !== undefined) set("importance", input.importance);
    if (category.id !== current.category_id) {
      set("category_id", category.id);
      set("category_overridden", true);
    }
    if (input.isCompleted !== undefined && input.isCompleted !== current.is_completed) {
      set("is_completed", input.isCompleted);
      sets.push(input.isCompleted ? "completed_at = now()" : "completed_at = NULL");
    }

    if (typeof input.priorityScore === "number") {
      set("priority_score", input.priorityScore);
      set("priority_overridden", true);
    } else {
      const resetOverride = input.priorityScore === null;
      const inputsChanged =
        input.dueAt !== undefined ||
        input.importance !== undefined ||
        input.estimatedMinutes !== undefined ||
        category.id !== current.category_id;
      if (resetOverride || (!current.priority_overridden && inputsChanged)) {
        const score = await this.computePriority(userId, {
          importance: input.importance ?? current.importance,
          dueAt: input.dueAt !== undefined ? input.dueAt : current.due_at,
          estimatedMinutes: input.estimatedMinutes !== undefined ? input.estimatedMinutes : current.estimated_minutes,
          category,
        });
        set("priority_score", score);
        if (resetOverride) set("priority_overridden", false);
      }
    }

    return withTransaction(this.db, async (tx) => {
      if (sets.length) {
        sets.push("updated_at = now()");
        await tx.query(`UPDATE tasks SET ${sets.join(", ")} WHERE user_id = $1 AND task_id = $2`, params);
      }
      if (input.tags !== undefined) {
        await this.replaceTags(tx, userId, taskId, input.tags);
        if (!sets.length) await tx.query("UPDATE tasks SET updated_at = now() WHERE task_id = $1", [taskId]);
      }
      return toDto(await this.fetchRow(tx, userId, taskId));
    });
  }

  async remove(userId: string, taskId: string): Promise<void> {
    const result = await this.db.query("DELETE FROM tasks WHERE user_id = $1 AND task_id = $2", [userId, taskId]);
    if (!result.rowCount) throw notFound("Task not found");
  }

  async duplicate(userId: string, taskId: string): Promise<TaskDto> {
    const source = await this.fetchRow(this.db, userId, taskId);
    return withTransaction(this.db, async (tx) => {
      const inserted = await tx.query<{ task_id: string }>(
        `INSERT INTO tasks (user_id, category_id, title, description, due_at, estimated_minutes, importance,
                            priority_score, priority_overridden, category_overridden, recurrence_rule)
         SELECT user_id, category_id, title, description, due_at, estimated_minutes, importance,
                priority_score, priority_overridden, category_overridden, recurrence_rule
         FROM tasks WHERE task_id = $1 RETURNING task_id`,
        [source.task_id],
      );
      const newId = inserted.rows[0]!.task_id;
      await tx.query(
        "INSERT INTO task_tags (task_id, tag_id) SELECT $1, tag_id FROM task_tags WHERE task_id = $2",
        [newId, source.task_id],
      );
      return toDto(await this.fetchRow(tx, userId, newId));
    });
  }

  async listTags(userId: string, prefix?: string): Promise<{ name: string; taskCount: number }[]> {
    const result = await this.db.query<{ name: string; task_count: string }>(
      `SELECT tg.name, count(tt.task_id) AS task_count FROM tags tg
       LEFT JOIN task_tags tt ON tt.tag_id = tg.tag_id
       WHERE tg.user_id = $1 AND ($2::text IS NULL OR tg.name ILIKE $2 || '%')
       GROUP BY tg.tag_id ORDER BY count(tt.task_id) DESC, lower(tg.name) LIMIT 50`,
      [userId, prefix ? prefix.replace(/[\\%_]/g, (m) => `\\${m}`) : null],
    );
    return result.rows.map((r) => ({ name: r.name, taskCount: Number(r.task_count) }));
  }

  async computePriority(
    userId: string,
    input: { importance: number; dueAt: Date | null; estimatedMinutes: number | null; category: { id: string; name: string } },
  ): Promise<number> {
    const now = new Date();
    try {
      const rate = await this.db.query<{ rate: number | null }>(
        `SELECT (count(*) FILTER (WHERE is_completed))::float / NULLIF(count(*), 0) AS rate
         FROM tasks WHERE user_id = $1 AND category_id = $2 AND created_at > now() - interval '30 days'`,
        [userId, input.category.id],
      );
      return await this.ai.scorePriority({
        importance: input.importance,
        dueAt: input.dueAt?.toISOString() ?? null,
        estimatedMinutes: input.estimatedMinutes,
        category: input.category.name,
        now: now.toISOString(),
        categoryCompletionRate: rate.rows[0]?.rate ?? null,
      });
    } catch (error) {
      if (error instanceof AiUnavailableError) return deadlineOnlyPriority(input.dueAt, now);
      throw error;
    }
  }

  private async fetchRow(q: Queryable, userId: string, taskId: string): Promise<TaskRow> {
    const result = await q.query<TaskRow>(
      `${TASK_SELECT} WHERE t.user_id = $1 AND t.task_id = $2 ${TASK_GROUP_BY}`,
      [userId, taskId],
    );
    if (!result.rows[0]) throw notFound("Task not found");
    return result.rows[0];
  }

  private async requireCategory(userId: string, categoryId: string): Promise<{ id: string; name: string }> {
    const result = await this.db.query<{ category_id: string; name: string }>(
      "SELECT category_id, name FROM categories WHERE user_id = $1 AND category_id = $2",
      [userId, categoryId],
    );
    if (!result.rows[0]) throw badRequest("Unknown category");
    return { id: result.rows[0].category_id, name: result.rows[0].name };
  }

  private async defaultCategory(userId: string): Promise<{ id: string; name: string }> {
    const result = await this.db.query<{ category_id: string; name: string }>(
      `SELECT category_id, name FROM categories WHERE user_id = $1
       ORDER BY (is_default AND name = 'Personal') DESC, is_default DESC, created_at LIMIT 1`,
      [userId],
    );
    if (!result.rows[0]) throw badRequest("No category available");
    return { id: result.rows[0].category_id, name: result.rows[0].name };
  }

  private async replaceTags(q: Queryable, userId: string, taskId: string, tags: string[]): Promise<void> {
    await q.query("DELETE FROM task_tags WHERE task_id = $1", [taskId]);
    const names = normalizeTags(tags);
    if (!names.length) return;
    await q.query(
      `WITH upserted AS (
         INSERT INTO tags (user_id, name) SELECT $1, unnest($2::text[])
         ON CONFLICT (user_id, lower(name)) DO UPDATE SET name = tags.name
         RETURNING tag_id
       )
       INSERT INTO task_tags (task_id, tag_id) SELECT $3, tag_id FROM upserted`,
      [userId, names, taskId],
    );
  }
}
