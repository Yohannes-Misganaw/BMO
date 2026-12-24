import type { Db } from "../../db/pool.js";
import { reportError } from "../../lib/report-error.js";
import { AI_WRITER } from "../sync/fields.js";
import { ChangedMeanwhileError, type FieldTimes, type TaskService, type UpdateTaskInput } from "../tasks/service.js";
import { AiUnavailableError } from "./client.js";
import type { AiQuota } from "./quota.js";

const LEASE = "2 minutes";
const QUOTA_WAIT = "1 hour";
const MAX_WAIT_MINUTES = 15;
const MAX_UNEXPECTED_FAILURES = 5;

export type QueuedKind = "interpret" | "evaluate" | "categorize";

type QueuedTask = {
  task_id: string;
  kind: QueuedKind;
  source_text: string | null;
  queued_at: Date;
  version: string;
  attempts: number;
  user_id: string;
  timezone: string;
};

export class AiTaskQueue {
  constructor(
    private readonly db: Db,
    private readonly tasks: TaskService,
    private readonly quota: AiQuota,
  ) {}

  async add(taskId: string, kind: QueuedKind, text: string | null, queuedAt: Date): Promise<void> {
    await this.db.query(
      `INSERT INTO ai_task_queue (task_id, kind, source_text, queued_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (task_id, kind) DO UPDATE
       SET source_text = EXCLUDED.source_text, queued_at = EXCLUDED.queued_at, next_attempt_at = now(), attempts = 0`,
      [taskId, kind, text, queuedAt],
    );
    await this.announce(taskId);
  }

  async run(limit: number, signal?: AbortSignal): Promise<number> {
    let finished = 0;
    for (let n = 0; n < limit && !signal?.aborted; n += 1) {
      const item = await this.claim();
      if (!item || signal?.aborted) break;
      if (await this.process(item)) finished += 1;
    }
    return finished;
  }

  private async claim(): Promise<QueuedTask | undefined> {
    const claimed = await this.db.query<QueuedTask>(
      `UPDATE ai_task_queue q SET next_attempt_at = now() + $1::interval, attempts = q.attempts + 1
       FROM (
         SELECT d.task_id, d.kind, u.user_id, u.timezone
         FROM ai_task_queue d
         JOIN tasks t ON t.task_id = d.task_id
         JOIN users u ON u.user_id = t.user_id
         WHERE d.next_attempt_at <= now() AND u.account_status = 'active' AND u.deletion_scheduled_at IS NULL
         ORDER BY d.next_attempt_at LIMIT 1
         FOR UPDATE OF d SKIP LOCKED
       ) due
       WHERE q.task_id = due.task_id AND q.kind = due.kind
       RETURNING q.task_id, q.kind, q.source_text, q.queued_at, q.queued_at::text AS version, q.attempts,
                 due.user_id, due.timezone`,
      [LEASE],
    );
    return claimed.rows[0];
  }

  private async process(item: QueuedTask): Promise<boolean> {
    const operation = item.kind === "interpret" ? "parse" : "evaluate";
    const logId = await this.quota.consume(item.user_id, item.timezone, operation);
    if (!logId) {
      await this.postpone(item, QUOTA_WAIT);
      return false;
    }
    try {
      const { fields, source } = await this.ask(item);
      await this.fill(item, fields);
      await this.finish(item);
      return source !== null;
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        await this.quota.refund(logId);
        await this.postpone(item, `${Math.min(2 ** (item.attempts - 1) * 0.25, MAX_WAIT_MINUTES)} minutes`);
        return false;
      }
      reportError(`Queued AI ${item.kind} failed`, error, `task ${item.task_id}`);
      if (item.attempts >= MAX_UNEXPECTED_FAILURES) await this.finish(item);
      return false;
    }
  }

  private async ask(item: QueuedTask): Promise<{ fields: UpdateTaskInput; source: string | null }> {
    if (item.kind === "interpret") {
      const s = await this.tasks.interpret(item.user_id, item.timezone, item.source_text!, item.queued_at);
      return {
        source: s.source,
        fields: {
          title: s.title,
          ...(s.description && { description: s.description }),
          ...(s.dueAt && { dueAt: new Date(s.dueAt) }),
          ...(s.estimatedMinutes && { estimatedMinutes: s.estimatedMinutes }),
          ...(s.tags.length && { tags: s.tags }),
          importance: s.importance,
          categoryId: s.categoryId,
        },
      };
    }
    const found = await this.tasks.getWithTimes(item.user_id, item.task_id);
    if (!found) return { fields: {}, source: null };
    const { title, description, dueAt, estimatedMinutes } = found.task;
    const proposal = await this.tasks.evaluate(item.user_id, item.timezone, {
      title,
      description,
      dueAt: dueAt ? new Date(dueAt) : null,
      estimatedMinutes,
    });
    const { categoryId, importance } = proposal;
    return { source: proposal.source, fields: item.kind === "categorize" ? { categoryId } : { categoryId, importance } };
  }

  private async fill(item: QueuedTask, fields: UpdateTaskInput): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const found = await this.tasks.getWithTimes(item.user_id, item.task_id);
      if (!found) return;
      const untouched = (field: string) => {
        const stored = found.times[field];
        return !stored || new Date(stored.at) <= item.queued_at;
      };
      const accepted = Object.fromEntries(
        Object.entries(fields).filter(([field]) => untouched(field)),
      ) as UpdateTaskInput;
      if (!Object.keys(accepted).length) return;
      const stamp = { at: item.queued_at.toISOString(), by: AI_WRITER };
      const times: FieldTimes = Object.fromEntries(Object.keys(accepted).map((field) => [field, stamp]));
      const fromEvaluation =
        accepted.categoryId !== undefined && accepted.importance !== undefined && untouched("priorityScore");
      try {
        await this.tasks.update(
          item.user_id,
          item.task_id,
          item.timezone,
          { ...accepted, fromEvaluation },
          { at: item.queued_at, times, expected: found.times },
        );
        return;
      } catch (error) {
        if (!(error instanceof ChangedMeanwhileError)) throw error;
      }
    }
    throw new Error(`Task ${item.task_id} kept changing while AI details were added`);
  }

  private async finish(item: QueuedTask): Promise<void> {
    await this.db.query("DELETE FROM ai_task_queue WHERE task_id = $1 AND kind = $2 AND queued_at = $3::timestamptz", [
      item.task_id,
      item.kind,
      item.version,
    ]);
    await this.announce(item.task_id);
  }

  private async postpone(item: QueuedTask, wait: string): Promise<void> {
    await this.db.query(
      `UPDATE ai_task_queue SET next_attempt_at = now() + $4::interval
       WHERE task_id = $1 AND kind = $2 AND queued_at = $3::timestamptz`,
      [item.task_id, item.kind, item.version, wait],
    );
  }

  private async announce(taskId: string): Promise<void> {
    await this.db.query("UPDATE tasks SET updated_at = now() WHERE task_id = $1", [taskId]);
  }
}
