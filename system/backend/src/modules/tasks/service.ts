import { randomUUID } from "node:crypto";
import { type Db, type Queryable, withTransaction } from "../../db/pool.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { type AiClient, AiUnavailableError, type ParsedTask } from "../ai/client.js";
import { AI_WRITER } from "../sync/fields.js";
import { deadlineOnlyPriority } from "./priority.js";
import {
  anchoredRule,
  nextOccurrence,
  publicRule,
  type Recurrence,
  sameRule,
  type StoredRecurrence,
} from "./recurrence.js";

export type SubtaskDto = {
  id: string;
  title: string;
  isCompleted: boolean;
  completedAt: string | null;
  sortOrder: number;
};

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
  recurrence: Recurrence | null;
  seriesId: string | null;
  occurrenceIndex: number;
  subtasks: SubtaskDto[];
  aiPending: boolean;
  fieldTimes: Record<string, string>;
  createdAt: string;
  updatedAt: string;
};

export type FieldTimes = Record<string, { at: string; by: string | null }>;

export type OfflineEdit = { at: Date; times: FieldTimes; expected: FieldTimes };

export type OfflineCreate = { taskId: string; at: Date; subtaskIds: string[] };

export class ChangedMeanwhileError extends Error {}

type SubtaskJson = {
  subtask_id: string;
  title: string;
  is_completed: boolean;
  completed_at: string | null;
  sort_order: number;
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
  recurrence_rule: StoredRecurrence | null;
  series_id: string | null;
  occurrence_index: number;
  subtasks: SubtaskJson[];
  ai_pending: boolean;
  field_times: FieldTimes;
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
  recurrence?: Recurrence | null;
  subtasks?: string[];
};

export type Suggestion = Omit<ParsedTask, "category"> & {
  categoryId: string;
  categoryName: string;
  priorityScore: number;
};

export type Proposal = {
  categoryId: string;
  categoryName: string;
  importance: number;
  priorityScore: number;
  source: "openai" | "rules";
};

export type UpdateTaskInput = Partial<Omit<CreateTaskInput, "priorityScore" | "subtasks">> & {
  priorityScore?: number | null;
  isCompleted?: boolean;
  fromEvaluation?: boolean;
};

type PlannedOccurrence = {
  seriesId: string;
  index: number;
  dueAt: Date;
  priorityScore: number;
  scoreLater: boolean;
};

const TASK_SELECT = `
  SELECT t.task_id, t.title, t.description, t.due_at, t.estimated_minutes, t.importance, t.priority_score,
         t.priority_overridden, t.category_id, c.name AS category_name, t.category_overridden, t.is_completed,
         t.completed_at, t.created_at, t.updated_at, t.recurrence_rule, t.series_id, t.occurrence_index,
         t.field_times,
         EXISTS (SELECT 1 FROM ai_task_queue q WHERE q.task_id = t.task_id) AS ai_pending,
         (SELECT COALESCE(json_agg(json_build_object(
                    'subtask_id', s.subtask_id, 'title', s.title, 'is_completed', s.is_completed,
                    'completed_at', s.completed_at, 'sort_order', s.sort_order)
                  ORDER BY s.sort_order, s.created_at), '[]')
          FROM subtasks s WHERE s.task_id = t.task_id) AS subtasks,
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
    recurrence: publicRule(row.recurrence_rule),
    seriesId: row.series_id,
    occurrenceIndex: row.occurrence_index,
    subtasks: row.subtasks.map((s) => ({
      id: s.subtask_id,
      title: s.title,
      isCompleted: s.is_completed,
      completedAt: s.completed_at ? new Date(s.completed_at).toISOString() : null,
      sortOrder: s.sort_order,
    })),
    aiPending: row.ai_pending,
    fieldTimes: Object.fromEntries(Object.entries(row.field_times).map(([field, time]) => [field, time.at])),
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

    const localMidnight = (days: number) => {
      const tz = param(timezone);
      return `((date_trunc('day', now() AT TIME ZONE ${tz}) + interval '${days} days') AT TIME ZONE ${tz})`;
    };

    if (filters.view === "today") {
      where.push("t.is_completed = false", `t.due_at < ${localMidnight(1)}`);
    } else if (filters.view === "upcoming") {
      where.push(
        "t.is_completed = false",
        `t.due_at >= ${localMidnight(1)}`,
        `t.due_at < ${localMidnight(8)}`,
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

  async getMany(userId: string, taskIds: string[]): Promise<Map<string, TaskDto>> {
    if (!taskIds.length) return new Map();
    const result = await this.db.query<TaskRow>(
      `${TASK_SELECT} WHERE t.user_id = $1 AND t.task_id = ANY($2::uuid[]) ${TASK_GROUP_BY}`,
      [userId, taskIds],
    );
    return new Map(result.rows.map((row) => [row.task_id, toDto(row)]));
  }

  async get(userId: string, taskId: string): Promise<TaskDto> {
    return toDto(await this.fetchRow(this.db, userId, taskId));
  }

  async create(userId: string, input: CreateTaskInput, offline?: OfflineCreate): Promise<TaskDto> {
    const category = input.categoryId
      ? await this.requireCategory(userId, input.categoryId)
      : await this.defaultCategory(userId);
    const importance = input.importance ?? 3;
    const dueAt = input.dueAt ?? null;
    const estimatedMinutes = input.estimatedMinutes ?? null;
    if (input.recurrence && !dueAt) throw badRequest("A repeating task needs a due date");
    const overridden = input.priorityScore !== undefined;
    const score = overridden
      ? input.priorityScore!
      : offline
        ? deadlineOnlyPriority(dueAt, new Date())
        : await this.computePriority(userId, { importance, dueAt, estimatedMinutes, category });

    const taskId = offline?.taskId ?? randomUUID();
    const rule = input.recurrence && dueAt ? anchoredRule(input.recurrence, dueAt, 0) : null;

    return withTransaction(this.db, async (tx) => {
      await tx.query(
        `INSERT INTO tasks (task_id, user_id, category_id, title, description, due_at, estimated_minutes, importance,
                            priority_score, priority_overridden, recurrence_rule, series_id, created_at, scored_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, COALESCE($13, now()),
                 CASE WHEN $13::timestamptz IS NULL THEN now() ELSE '-infinity' END)`,
        [
          taskId,
          userId,
          category.id,
          input.title,
          input.description ?? null,
          dueAt,
          estimatedMinutes,
          importance,
          score,
          overridden,
          rule ? JSON.stringify(rule) : null,
          rule ? taskId : null,
          offline?.at ?? null,
        ],
      );
      if (input.tags?.length) await this.replaceTags(tx, userId, taskId, input.tags);
      if (input.subtasks?.length) {
        await tx.query(
          `INSERT INTO subtasks (task_id, title, sort_order, subtask_id)
           SELECT $1, title, ord - 1, COALESCE(id, gen_random_uuid())
           FROM unnest($2::text[], $3::uuid[]) WITH ORDINALITY AS u(title, id, ord)`,
          [taskId, input.subtasks, offline?.subtaskIds ?? []],
        );
      }
      return toDto(await this.fetchRow(tx, userId, taskId));
    });
  }

  async update(
    userId: string,
    taskId: string,
    timezone: string,
    input: UpdateTaskInput,
    offline?: OfflineEdit,
  ): Promise<{ task: TaskDto; nextOccurrence: TaskDto | null }> {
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
      if (!input.fromEvaluation) set("category_overridden", offline?.times.categoryId?.by !== AI_WRITER);
    }
    if (input.fromEvaluation) set("category_overridden", false);
    const completing = input.isCompleted === true && !current.is_completed;
    if (input.isCompleted !== undefined && input.isCompleted !== current.is_completed) {
      set("is_completed", input.isCompleted);
      set("completed_at", input.isCompleted ? (offline?.at ?? new Date()) : null);
    }

    const finalDue = input.dueAt !== undefined ? input.dueAt : current.due_at;
    const currentRule = publicRule(current.recurrence_rule);
    const requestedRule = input.recurrence !== undefined ? input.recurrence : currentRule;
    if (requestedRule && !finalDue) {
      throw badRequest(
        input.recurrence ? "A repeating task needs a due date" : "Stop repeating this task before clearing its due date",
      );
    }
    const dueMoved = (finalDue?.getTime() ?? null) !== (current.due_at?.getTime() ?? null);
    let finalRule = current.recurrence_rule;
    if (!sameRule(requestedRule, currentRule) || (requestedRule && dueMoved)) {
      finalRule = requestedRule && finalDue ? anchoredRule(requestedRule, finalDue, current.occurrence_index) : null;
      set("recurrence_rule", finalRule ? JSON.stringify(finalRule) : null);
      if (finalRule && !current.series_id) set("series_id", current.task_id);
    }

    if (typeof input.priorityScore === "number") {
      set("priority_score", input.priorityScore);
      set("priority_overridden", true);
    } else {
      const resetOverride = input.priorityScore === null || (input.fromEvaluation ?? false);
      const inputsChanged =
        input.dueAt !== undefined ||
        input.importance !== undefined ||
        input.estimatedMinutes !== undefined ||
        category.id !== current.category_id;
      if (resetOverride || (!current.priority_overridden && inputsChanged)) {
        const score = offline
          ? deadlineOnlyPriority(finalDue, new Date())
          : await this.computePriority(userId, {
              importance: input.importance ?? current.importance,
              dueAt: finalDue,
              estimatedMinutes:
                input.estimatedMinutes !== undefined ? input.estimatedMinutes : current.estimated_minutes,
              category,
            });
        set("priority_score", score);
        if (offline) sets.push("scored_at = '-infinity'");
        if (resetOverride) set("priority_overridden", false);
      }
    }

    const reopening = input.isCompleted === false && current.is_completed;
    const ruleChanged = !sameRule(requestedRule, currentRule);
    const keepsPinnedPriority =
      typeof input.priorityScore === "number" ||
      (current.priority_overridden && input.priorityScore !== null && !input.fromEvaluation);
    const upcoming =
      completing && finalRule
        ? await this.planNextOccurrence(userId, current, finalRule, timezone, {
            importance: input.importance ?? current.importance,
            estimatedMinutes: input.estimatedMinutes !== undefined ? input.estimatedMinutes : current.estimated_minutes,
            category,
            pinnedScore: keepsPinnedPriority ? (input.priorityScore ?? Number(current.priority_score)) : null,
            scoreLater: offline !== undefined,
          })
        : null;

    const tagTime: FieldTimes = input.tags !== undefined ? { tags: { at: new Date().toISOString(), by: null } } : {};
    const newTimes = { ...tagTime, ...offline?.times };
    if (Object.keys(newTimes).length) {
      params.push(JSON.stringify(newTimes));
      sets.push(`field_times = field_times || $${params.length}::jsonb`);
    }

    return withTransaction(this.db, async (tx) => {
      if (sets.length) {
        sets.push("updated_at = now()");
        let unchanged = "";
        if (offline) {
          params.push(JSON.stringify(offline.expected));
          unchanged = `AND field_times = $${params.length}::jsonb`;
        }
        const updated = await tx.query(
          `UPDATE tasks SET ${sets.join(", ")} WHERE user_id = $1 AND task_id = $2 ${unchanged}`,
          params,
        );
        if (offline && !updated.rowCount) throw new ChangedMeanwhileError();
      }
      if (input.tags !== undefined) await this.replaceTags(tx, userId, taskId, input.tags);
      if (current.series_id && ruleChanged) {
        await this.applyRuleToLaterOccurrences(tx, current, requestedRule);
      }
      if (current.series_id && reopening) {
        await tx.query(
          `DELETE FROM tasks
           WHERE user_id = $1 AND series_id = $2 AND occurrence_index > $3
             AND NOT is_completed AND updated_at = created_at`,
          [userId, current.series_id, current.occurrence_index],
        );
      }
      const nextId = upcoming ? await this.insertOccurrence(tx, taskId, upcoming) : null;
      return {
        task: toDto(await this.fetchRow(tx, userId, taskId)),
        nextOccurrence: nextId ? toDto(await this.fetchRow(tx, userId, nextId)) : null,
      };
    });
  }

  async remove(userId: string, taskId: string): Promise<void> {
    const result = await this.db.query("DELETE FROM tasks WHERE user_id = $1 AND task_id = $2", [userId, taskId]);
    if (!result.rowCount) throw notFound("Task not found");
  }

  async removeUnchanged(userId: string, taskId: string, expected: FieldTimes): Promise<boolean> {
    const result = await this.db.query(
      "DELETE FROM tasks WHERE user_id = $1 AND task_id = $2 AND field_times = $3::jsonb",
      [userId, taskId, JSON.stringify(expected)],
    );
    return result.rowCount === 1;
  }

  async getWithTimes(userId: string, taskId: string): Promise<{ task: TaskDto; times: FieldTimes } | null> {
    const result = await this.db.query<TaskRow>(
      `${TASK_SELECT} WHERE t.user_id = $1 AND t.task_id = $2 ${TASK_GROUP_BY}`,
      [userId, taskId],
    );
    const row = result.rows[0];
    return row ? { task: toDto(row), times: row.field_times } : null;
  }

  async listChanged(
    userId: string,
    since: string | null,
    after: { xid: string; taskId: string } | null,
    limit: number,
  ): Promise<{ tasks: TaskDto[]; next: { xid: string; taskId: string } | null }> {
    const result = await this.db.query<TaskRow & { changed_xid: string }>(
      `${TASK_SELECT.replace("SELECT", "SELECT t.changed_xid::text AS changed_xid,")}
       WHERE t.task_id IN (
         SELECT task_id FROM tasks
         WHERE user_id = $1 AND ($2::text IS NULL OR changed_xid >= $2::text::xid8)
           AND ($3::text IS NULL OR (changed_xid, task_id) > ($3::text::xid8, $4::uuid))
         ORDER BY changed_xid, task_id LIMIT $5
       )
       ${TASK_GROUP_BY} ORDER BY t.changed_xid, t.task_id`,
      [userId, since, after?.xid ?? null, after?.taskId ?? null, limit],
    );
    const last = result.rows.length === limit ? result.rows.at(-1)! : null;
    return { tasks: result.rows.map(toDto), next: last ? { xid: last.changed_xid, taskId: last.task_id } : null };
  }

  async duplicate(userId: string, taskId: string): Promise<TaskDto> {
    const source = await this.fetchRow(this.db, userId, taskId);
    const newId = randomUUID();
    const rule =
      source.recurrence_rule && source.due_at ? anchoredRule(source.recurrence_rule, source.due_at, 0) : null;
    return withTransaction(this.db, async (tx) => {
      await tx.query(
        `INSERT INTO tasks (task_id, user_id, category_id, title, description, due_at, estimated_minutes, importance,
                            priority_score, priority_overridden, category_overridden, recurrence_rule, series_id)
         SELECT $2, user_id, category_id, title, description, due_at, estimated_minutes, importance,
                priority_score, priority_overridden, category_overridden, $3::jsonb, $4::uuid
         FROM tasks WHERE task_id = $1`,
        [source.task_id, newId, rule ? JSON.stringify(rule) : null, rule ? newId : null],
      );
      await this.copyTagsAndSubtasks(tx, source.task_id, newId);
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

  async interpret(userId: string, timezone: string, text: string, writtenAt: Date): Promise<Suggestion> {
    const categories = await this.db.query<{ category_id: string; name: string }>(
      "SELECT category_id, name FROM categories WHERE user_id = $1 ORDER BY is_default DESC, created_at",
      [userId],
    );
    const parsed = await this.ai.parse({
      text,
      now: writtenAt.toISOString(),
      timezone,
      categories: categories.rows.map((c) => c.name),
    });
    const category =
      categories.rows.find((c) => c.name.toLowerCase() === parsed.category.toLowerCase()) ??
      categories.rows.find((c) => c.name === "Personal") ??
      categories.rows[0]!;
    const { title, description, dueAt, estimatedMinutes, importance, tags, source } = parsed;
    const priorityScore = await this.computePriority(userId, {
      importance,
      dueAt: dueAt ? new Date(dueAt) : null,
      estimatedMinutes,
      category: { id: category.category_id, name: category.name },
    });
    return {
      title,
      description,
      dueAt,
      estimatedMinutes,
      importance,
      tags,
      categoryId: category.category_id,
      categoryName: category.name,
      priorityScore,
      source,
    };
  }

  async evaluate(
    userId: string,
    timezone: string,
    task: { title: string; description: string | null; dueAt: Date | null; estimatedMinutes: number | null },
  ): Promise<Proposal> {
    const categories = await this.db.query<{ category_id: string; name: string }>(
      "SELECT category_id, name FROM categories WHERE user_id = $1 ORDER BY is_default DESC, created_at",
      [userId],
    );
    const evaluation = await this.ai.evaluate({
      title: task.title,
      description: task.description,
      dueAt: task.dueAt?.toISOString() ?? null,
      now: new Date().toISOString(),
      timezone,
      categories: categories.rows.map((c) => c.name),
    });
    const category = categories.rows.find((c) => c.name === evaluation.category)!;
    const priorityScore = await this.computePriority(userId, {
      importance: evaluation.importance,
      dueAt: task.dueAt,
      estimatedMinutes: task.estimatedMinutes,
      category: { id: category.category_id, name: category.name },
    });
    return {
      categoryId: category.category_id,
      categoryName: category.name,
      importance: evaluation.importance,
      priorityScore,
      source: evaluation.source,
    };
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

  private async planNextOccurrence(
    userId: string,
    current: TaskRow,
    rule: StoredRecurrence,
    timezone: string,
    fields: {
      importance: number;
      estimatedMinutes: number | null;
      category: { id: string; name: string };
      pinnedScore: number | null;
      scoreLater: boolean;
    },
  ): Promise<PlannedOccurrence | null> {
    const seriesId = current.series_id ?? current.task_id;
    const later = await this.db.query(
      "SELECT 1 FROM tasks WHERE user_id = $1 AND series_id = $2 AND occurrence_index > $3 LIMIT 1",
      [userId, seriesId, current.occurrence_index],
    );
    if (later.rowCount) return null;
    const next = await nextOccurrence(this.db, rule, timezone, current.occurrence_index + 1, new Date());
    const priorityScore =
      fields.pinnedScore ??
      (fields.scoreLater
        ? deadlineOnlyPriority(next.dueAt, new Date())
        : await this.computePriority(userId, { ...fields, dueAt: next.dueAt }));
    return { seriesId, index: next.index, dueAt: next.dueAt, priorityScore, scoreLater: fields.scoreLater };
  }

  private async insertOccurrence(
    q: Queryable,
    sourceId: string,
    plan: PlannedOccurrence,
  ): Promise<string | null> {
    const newId = randomUUID();
    const inserted = await q.query(
      `INSERT INTO tasks (task_id, user_id, category_id, title, description, due_at, estimated_minutes, importance,
                          priority_score, priority_overridden, category_overridden, recurrence_rule,
                          series_id, occurrence_index, scored_at)
       SELECT $2, user_id, category_id, title, description, $3, estimated_minutes, importance,
              CASE WHEN priority_overridden THEN priority_score ELSE $4 END, priority_overridden,
              category_overridden, recurrence_rule, $5, $6, CASE WHEN $7 THEN '-infinity' ELSE now() END
       FROM tasks WHERE task_id = $1
       ON CONFLICT (series_id, occurrence_index) WHERE series_id IS NOT NULL DO NOTHING`,
      [sourceId, newId, plan.dueAt, plan.priorityScore, plan.seriesId, plan.index, plan.scoreLater],
    );
    if (!inserted.rowCount) return null;
    await this.copyTagsAndSubtasks(q, sourceId, newId);
    return newId;
  }

  private async applyRuleToLaterOccurrences(q: Queryable, current: TaskRow, rule: Recurrence | null): Promise<void> {
    await q.query(
      `UPDATE tasks SET
         recurrence_rule = CASE WHEN $3::text IS NULL THEN NULL ELSE jsonb_build_object(
           'unit', $3::text, 'interval', $4::int,
           'anchorAt', to_jsonb(due_at) #>> '{}', 'anchorIndex', occurrence_index) END,
         updated_at = now()
       WHERE series_id = $1 AND occurrence_index > $2 AND NOT is_completed`,
      [current.series_id, current.occurrence_index, rule?.unit ?? null, rule?.interval ?? null],
    );
  }

  private async copyTagsAndSubtasks(q: Queryable, sourceId: string, targetId: string): Promise<void> {
    await q.query("INSERT INTO task_tags (task_id, tag_id) SELECT $1, tag_id FROM task_tags WHERE task_id = $2", [
      targetId,
      sourceId,
    ]);
    await q.query(
      `INSERT INTO subtasks (task_id, title, sort_order)
       SELECT $1, title, sort_order FROM subtasks WHERE task_id = $2`,
      [targetId, sourceId],
    );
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
