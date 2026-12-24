import { z } from "zod";
import { createLockPool, type Db, withTransaction } from "../../db/pool.js";
import { HttpError, unauthorized } from "../../lib/errors.js";
import { reportError } from "../../lib/report-error.js";
import type { AiClient } from "../ai/client.js";
import type { AiTaskQueue } from "../ai/task-queue.js";
import { type AuthService, type PublicUser, toPublicUser, USER_COLUMNS, type UserRow } from "../auth/service.js";
import { rescoreStaleTasks } from "../tasks/rescore.js";
import { ChangedMeanwhileError, type TaskDto, type TaskService, type UpdateTaskInput } from "../tasks/service.js";
import type { SubtaskService } from "../tasks/subtasks.js";
import { type Cursor, readCursor, writeCursor } from "./cursor.js";
import { type Edit, editedLater, mergeFields, type Overwritten } from "./fields.js";
import { type Change, changeSchema, type SyncRequest } from "./schemas.js";

const PAGE_SIZE = 1000;
const MERGE_ATTEMPTS = 5;
const SCORING_WAIT_MS = 2000;
const CATEGORIES = `
  SELECT COALESCE(json_agg(json_build_object('id', c.category_id, 'name', c.name, 'isDefault', c.is_default)
                           ORDER BY c.is_default DESC, lower(c.name)), '[]')
  FROM categories c WHERE c.user_id = $1`;

export type ChangeResult = {
  id: string;
  status: "applied" | "kept" | "gone" | "rejected";
  title?: string;
  overwritten?: Overwritten[];
  message?: string;
};

type SyncedCategory = { id: string; name: string; isDefault: boolean };

export type SyncResponse = {
  results: ChangeResult[];
  tasks: TaskDto[];
  deleted: string[];
  categories: SyncedCategory[];
  user: PublicUser;
  reset: boolean;
  cursor: string;
  hasMore: boolean;
};

type LatestState = {
  xid: string;
  reachable: boolean;
  has_changes: boolean;
  has_deletions: boolean;
  categories: SyncedCategory[];
} & UserRow;
type Outcome = Omit<ChangeResult, "id">;
type ChangeOf<T extends Change["type"]> = Extract<Change, { type: T }>;

const APPLIED: Outcome = { status: "applied" };

export class SyncService {
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly locks: Db;

  constructor(
    private readonly db: Db,
    private readonly ai: AiClient,
    private readonly tasks: TaskService,
    private readonly subtasks: SubtaskService,
    private readonly queue: AiTaskQueue,
    private readonly auth: AuthService,
  ) {
    this.locks = createLockPool(db);
  }

  async sync(userId: string, timezone: string, request: SyncRequest): Promise<SyncResponse> {
    const results = request.changes.length
      ? await this.inTurn(userId, () => this.whileLocked(userId, () => this.applyAll(userId, timezone, request)))
      : [];
    if (results.some((r) => r.status === "applied")) await this.score(userId);

    const cursor = readCursor(request.cursor);
    const latest = await this.latestState(userId, cursor);
    const reset = !latest.reachable || cursor.since === null;
    const position = latest.reachable ? cursor : { since: null, page: null };
    const next = position.page?.next ?? latest.xid;

    const isQuiet = position.since !== null && position.page === null && !latest.has_changes;
    const { tasks, next: more } = isQuiet
      ? { tasks: [], next: null }
      : await this.tasks.listChanged(userId, position.since, position.page, PAGE_SIZE);
    const listed = new Set(tasks.map((t) => t.id));
    const touched = request.changes.map((c) => c.taskId).filter((id): id is string => typeof id === "string");
    const missing = [...new Set(touched)].filter((id) => !listed.has(id) && isUuid(id));
    const extra = await this.tasks.getMany(userId, missing);

    const deleted =
      position.since === null || latest.has_deletions || missing.length
        ? await this.listDeleted(userId, position.since ?? latest.xid, missing)
        : [];
    return {
      results,
      tasks: [...tasks, ...extra.values()],
      deleted,
      categories: isQuiet ? latest.categories : await this.listCategories(userId),
      user: isQuiet ? toPublicUser(latest) : await this.auth.getUser(userId),
      reset,
      cursor: writeCursor(more ? { since: position.since, page: { next, ...more } } : { since: next, page: null }),
      hasMore: more !== null,
    };
  }

  private async inTurn<T>(userId: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(userId) ?? Promise.resolve()).then(work, work);
    this.turns.set(userId, turn);
    try {
      return await turn;
    } finally {
      if (this.turns.get(userId) === turn) this.turns.delete(userId);
    }
  }

  private whileLocked<T>(userId: string, work: () => Promise<T>): Promise<T> {
    return withTransaction(this.locks, async (lock) => {
      await lock.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`sync:${userId}`]);
      return work();
    });
  }

  private async latestState(userId: string, { since, page }: Cursor): Promise<LatestState> {
    const result = await this.db.query<LatestState>({
      name: "sync-latest-state",
      text: `SELECT x::text AS xid, ($2::text IS NULL OR $2::text::xid8 <= x) AS reachable,
                    EXISTS (SELECT 1 FROM tasks WHERE user_id = $1 AND changed_xid >= $3::text::xid8) AS has_changes,
                    EXISTS (SELECT 1 FROM deleted_tasks WHERE user_id = $1 AND changed_xid >= $3::text::xid8) AS has_deletions,
                    (${CATEGORIES}) AS categories,
                    ${USER_COLUMNS}
             FROM users u, (SELECT pg_snapshot_xmin(pg_current_snapshot()) AS x) s
             WHERE u.user_id = $1`,
      values: [userId, page?.next ?? since, since],
    });
    if (!result.rows[0]) throw unauthorized();
    return result.rows[0];
  }

  private async listCategories(userId: string): Promise<SyncedCategory[]> {
    const result = await this.db.query<{ categories: SyncedCategory[] }>(`SELECT (${CATEGORIES}) AS categories`, [userId]);
    return result.rows[0]!.categories;
  }

  private async listDeleted(userId: string, since: string, taskIds: string[]): Promise<string[]> {
    const result = await this.db.query<{ task_id: string }>(
      `SELECT task_id FROM deleted_tasks
       WHERE user_id = $1 AND (changed_xid >= $2::text::xid8 OR task_id = ANY($3::uuid[]))`,
      [userId, since, taskIds],
    );
    return result.rows.map((r) => r.task_id);
  }

  private async score(userId: string): Promise<void> {
    const scoring = rescoreStaleTasks(this.db, this.ai, userId).catch((error: unknown) =>
      reportError("Scoring synchronized tasks failed", error),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([scoring, new Promise((resolve) => (timer = setTimeout(resolve, SCORING_WAIT_MS)))]);
    clearTimeout(timer);
  }

  private async applyAll(userId: string, timezone: string, request: SyncRequest): Promise<ChangeResult[]> {
    const done = await this.db.query<{ operation_id: string; result: ChangeResult }>(
      "SELECT operation_id, result FROM sync_operations WHERE user_id = $1 AND operation_id = ANY($2::uuid[])",
      [userId, request.changes.map((c) => c.id)],
    );
    const known = new Map(done.rows.map((r) => [r.operation_id, r.result]));
    const skew = Date.now() - request.sentAt.getTime();
    const results: ChangeResult[] = [];
    for (const raw of request.changes) {
      const id = raw.id.toLowerCase();
      const result = known.get(id) ?? { ...(await this.applyOne(userId, timezone, request.clientId, raw, skew)), id: raw.id };
      if (!known.has(id)) {
        await this.db.query(
          "INSERT INTO sync_operations (user_id, operation_id, result) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
          [userId, id, JSON.stringify(result)],
        );
        known.set(id, result);
      }
      results.push(result);
    }
    return results;
  }

  private async applyOne(
    userId: string,
    timezone: string,
    clientId: string,
    raw: unknown,
    skew: number,
  ): Promise<Outcome> {
    const parsed = changeSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { status: "rejected", message: `${issue?.path.join(".") || "change"}: ${issue?.message}` };
    }
    const change = parsed.data;
    const at = new Date(Math.min(change.at.getTime() + skew, Date.now()));
    try {
      return await this.apply(userId, timezone, change, { clientId, at, seen: "seen" in change ? change.seen : {} });
    } catch (error) {
      if (error instanceof HttpError && error.status < 500) return { status: "rejected", message: error.message };
      if (isDataError(error)) {
        reportError("Applying a synchronized change failed", error);
        return { status: "rejected", message: "The server could not store it" };
      }
      throw error;
    }
  }

  private async apply(userId: string, timezone: string, change: Change, edit: Edit): Promise<Outcome> {
    if (change.type === "task.create") return this.create(userId, change, edit);

    const found = await this.tasks.getWithTimes(userId, change.taskId);
    if (!found) return change.type === "task.delete" ? APPLIED : this.missing(userId, change.taskId);
    const title = found.task.title;

    switch (change.type) {
      case "task.update":
        return this.update(userId, timezone, change, edit);
      case "task.delete":
        return this.remove(userId, change, edit);
      case "task.evaluate":
        await this.queue.add(change.taskId, change.scope === "category" ? "categorize" : "evaluate", null, edit.at);
        return APPLIED;
      case "step.add":
        await this.subtasks.addExisting(userId, change.taskId, change.stepId, change.title, edit);
        return APPLIED;
      case "step.update": {
        const outcome = await this.subtasks.merge(userId, change.taskId, change.stepId, change.fields, edit);
        return outcome === "gone"
          ? { status: "gone", title, message: "The step was deleted on another device" }
          : { status: "applied", title, overwritten: outcome };
      }
      case "step.delete": {
        const kept = await this.subtasks.removeUnlessEdited(userId, change.taskId, change.stepId, edit);
        return kept ? { status: "kept", title: kept.keptTitle } : APPLIED;
      }
      case "steps.order":
        return {
          status: "applied",
          title,
          overwritten: await this.subtasks.arrange(userId, change.taskId, change.ids, edit),
        };
    }
  }

  private async missing(userId: string, taskId: string): Promise<Outcome> {
    const deleted = await this.db.query<{ title: string }>(
      "SELECT title FROM deleted_tasks WHERE user_id = $1 AND task_id = $2",
      [userId, taskId],
    );
    return deleted.rows[0]
      ? { status: "gone", title: deleted.rows[0].title }
      : { status: "rejected", message: "This task does not exist" };
  }

  private async create(userId: string, change: ChangeOf<"task.create">, edit: Edit): Promise<Outcome> {
    if (await this.tasks.getWithTimes(userId, change.taskId)) {
      if (change.interpret) await this.queue.add(change.taskId, "interpret", change.interpret, edit.at);
      return APPLIED;
    }
    const missing = await this.missing(userId, change.taskId);
    if (missing.status === "gone") return APPLIED;

    const { categoryId, ...fields } = change.fields;
    const knownCategory = categoryId !== undefined && (await this.hasCategory(userId, categoryId));
    const task = await this.tasks.create(
      userId,
      { ...fields, ...(knownCategory && { categoryId }), subtasks: change.steps.map((s) => s.title) },
      { taskId: change.taskId, at: edit.at, subtaskIds: change.steps.map((s) => s.id) },
    );
    if (change.interpret) await this.queue.add(task.id, "interpret", change.interpret, edit.at);
    if (!categoryId || knownCategory) return APPLIED;
    return {
      status: "applied",
      title: task.title,
      overwritten: [{ field: "categoryId", winner: "other-device", kept: task.categoryId, lost: categoryId }],
    };
  }

  private async update(
    userId: string,
    timezone: string,
    change: ChangeOf<"task.update">,
    edit: Edit,
  ): Promise<Outcome> {
    for (let attempt = 0; attempt < MERGE_ATTEMPTS; attempt += 1) {
      const found = await this.tasks.getWithTimes(userId, change.taskId);
      if (!found) return this.missing(userId, change.taskId);
      const { task, times } = found;
      const fields: UpdateTaskInput = { ...change.fields };
      const overwritten: Overwritten[] = [];
      if (fields.categoryId && !(await this.hasCategory(userId, fields.categoryId))) {
        overwritten.push({ field: "categoryId", winner: "other-device", kept: task.categoryId, lost: fields.categoryId });
        delete fields.categoryId;
      }
      const merged = mergeFields(task, times, fields, edit);
      overwritten.push(...merged.overwritten);
      const outcome: Outcome = { status: "applied", title: merged.accepted.title ?? task.title, overwritten };
      if (!Object.keys(merged.accepted).length) return outcome;

      const { categoryId, importance, priorityScore } = merged.accepted;
      const fromEvaluation =
        change.fromEvaluation && categoryId !== undefined && importance !== undefined && priorityScore === undefined;
      try {
        await this.tasks.update(
          userId,
          change.taskId,
          timezone,
          { ...merged.accepted, fromEvaluation },
          { at: edit.at, times: merged.stamps, expected: times },
        );
        return outcome;
      } catch (error) {
        if (!(error instanceof ChangedMeanwhileError)) throw error;
      }
    }
    throw new Error(`Task ${change.taskId} kept changing while a synchronized edit was applied`);
  }

  private async remove(userId: string, change: ChangeOf<"task.delete">, edit: Edit): Promise<Outcome> {
    for (let attempt = 0; attempt < MERGE_ATTEMPTS; attempt += 1) {
      const found = await this.tasks.getWithTimes(userId, change.taskId);
      if (!found) return APPLIED;
      if (editedLater(found.times, edit) || (await this.subtasks.anyEditedLater(change.taskId, edit))) return { status: "kept", title: found.task.title };
      if (await this.tasks.removeUnchanged(userId, change.taskId, found.times)) return APPLIED;
    }
    throw new Error(`Task ${change.taskId} kept changing while a synchronized deletion was applied`);
  }

  private async hasCategory(userId: string, categoryId: string): Promise<boolean> {
    const found = await this.db.query("SELECT 1 FROM categories WHERE user_id = $1 AND category_id = $2", [
      userId,
      categoryId,
    ]);
    return found.rowCount === 1;
  }
}

const isUuid = (value: string): boolean => z.string().uuid().safeParse(value).success;

function isDataError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^2[23]/.test(code);
}
