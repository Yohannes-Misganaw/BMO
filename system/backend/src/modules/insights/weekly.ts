import type { Db, Queryable } from "../../db/pool.js";
import { reportError } from "../../lib/report-error.js";
import { type AiClient, AiUnavailableError, type WeeklyReviewRequest } from "../ai/client.js";
import type { AiQuota } from "../ai/quota.js";

const LISTED_TASKS = 20;

export const WEEKLY_NOTICES = {
  empty: "No task activity in the past week.",
  unavailable: "Suggestions are temporarily unavailable, so this review only has the numbers.",
} as const;

type ReviewedTask = { id: string; title: string; at: string };

type StoredReview = {
  periodStart: string;
  periodEnd: string;
  counts: { completed: number; deferred: number; overdue: number };
  completed: ReviewedTask[];
  deferred: ReviewedTask[];
  overdue: ReviewedTask[];
  summary: string | null;
  suggestions: string[];
  source: "openai" | "rules" | "fallback";
  notice: string | null;
};

export type WeeklyReview = StoredReview & { id: string; generatedAt: string; readAt: string | null };

type DueUser = { user_id: string; timezone: string };
type TaskRow = {
  bucket: "completed" | "deferred" | "overdue" | "upcoming";
  task_id: string;
  title: string;
  at: Date;
  due_at: Date;
  estimated_minutes: number | null;
  importance: number;
  total: number;
};

const LAST_SLOT = `(
  SELECT max(slot) FROM (
    SELECT ((now() AT TIME ZONE u.timezone)::date - d + p.weekly_review_time) AT TIME ZONE u.timezone AS slot
    FROM generate_series(0, 7) AS d
    WHERE extract(dow FROM (now() AT TIME ZONE u.timezone)::date - d) = p.weekly_review_day
  ) s WHERE slot <= now())`;

const BATCH_LOCK = "hashtext('taps.weekly-reviews')";

export class WeeklyReviewService {
  constructor(
    private readonly db: Db,
    private readonly ai: AiClient,
    private readonly quota: AiQuota,
  ) {}

  async generateDue(batchSize: number): Promise<number> {
    const client = await this.db.connect();
    let lockLost: Error | undefined;
    try {
      const lock = await client.query<{ held: boolean }>(`SELECT pg_try_advisory_lock(${BATCH_LOCK}) AS held`);
      if (!lock.rows[0]!.held) return 0;
      try {
        return await this.generateFor(await this.findDue(client, batchSize));
      } finally {
        await client.query(`SELECT pg_advisory_unlock(${BATCH_LOCK})`).catch((error: Error) => (lockLost = error));
      }
    } finally {
      client.release(lockLost);
    }
  }

  private async findDue(q: Queryable, batchSize: number): Promise<DueUser[]> {
    const due = await q.query<DueUser>(
      `SELECT u.user_id, u.timezone
       FROM users u
       JOIN notification_preferences p ON p.user_id = u.user_id
       CROSS JOIN LATERAL ${LAST_SLOT} AS last(slot)
       WHERE u.account_status = 'active' AND u.deletion_scheduled_at IS NULL AND u.created_at < last.slot
         AND NOT EXISTS (SELECT 1 FROM recommendations r
                         WHERE r.user_id = u.user_id AND r.type = 'weekly'
                           AND r.generated_at >= last.slot - interval '1 day')
       ORDER BY u.user_id
       LIMIT $1`,
      [batchSize],
    );
    return due.rows;
  }

  private async generateFor(users: DueUser[]): Promise<number> {
    let generated = 0;
    for (const user of users) {
      try {
        await this.generate(user.user_id, user.timezone);
        generated += 1;
      } catch (error) {
        reportError("Weekly review failed", error, `user ${user.user_id}`);
      }
    }
    return generated;
  }

  async generate(userId: string, timezone: string): Promise<void> {
    const now = new Date();
    const rows = await this.db.query<TaskRow>(
      `WITH picked AS (
         SELECT 'completed' AS bucket, t.*, t.completed_at AS at FROM tasks t
         WHERE t.user_id = $1 AND t.is_completed AND t.completed_at > $2::timestamptz - interval '7 days'
         UNION ALL
         SELECT 'deferred', t.*, d.at FROM tasks t
         JOIN (SELECT task_id, max(created_at) AS at FROM task_deferrals
               WHERE user_id = $1 AND created_at > $2::timestamptz - interval '7 days' GROUP BY task_id) d
           ON d.task_id = t.task_id
         WHERE NOT t.is_completed
         UNION ALL
         SELECT 'overdue', t.*, t.due_at FROM tasks t WHERE t.user_id = $1 AND NOT t.is_completed AND t.due_at < $2
         UNION ALL
         SELECT 'upcoming', t.*, t.due_at FROM tasks t
         WHERE t.user_id = $1 AND NOT t.is_completed
           AND t.due_at >= $2 AND t.due_at < $2::timestamptz + interval '7 days'
       ), ranked AS (
         SELECT *, count(*) OVER (PARTITION BY bucket)::int AS total,
                row_number() OVER (PARTITION BY bucket ORDER BY priority_score DESC, at DESC) AS position
         FROM picked
       )
       SELECT bucket, task_id, title, at, due_at, estimated_minutes, importance, total
       FROM ranked WHERE position <= $3 ORDER BY bucket, position`,
      [userId, now, LISTED_TASKS],
    );
    const bucket = (name: TaskRow["bucket"]) => rows.rows.filter((r) => r.bucket === name);
    const reviewed = (name: TaskRow["bucket"]) =>
      bucket(name).map((r) => ({ id: r.task_id, title: r.title, at: r.at.toISOString() }));
    const counts = {
      completed: bucket("completed")[0]?.total ?? 0,
      deferred: bucket("deferred")[0]?.total ?? 0,
      overdue: bucket("overdue")[0]?.total ?? 0,
    };
    const upcoming = bucket("upcoming");
    const quiet = !counts.completed && !counts.deferred && !counts.overdue && !upcoming.length;
    const toRequestTask = (r: TaskRow) => ({
      title: r.title,
      dueAt: r.due_at.toISOString(),
      estimatedMinutes: r.estimated_minutes,
      importance: r.importance,
    });
    const advice = quiet
      ? { summary: null, suggestions: [], source: "rules" as const, notice: WEEKLY_NOTICES.empty }
      : await this.advise(userId, timezone, {
          now: now.toISOString(),
          timezone,
          counts,
          completed: bucket("completed").map((r) => r.title),
          deferred: bucket("deferred").map((r) => r.title),
          overdue: bucket("overdue").map(toRequestTask),
          upcoming: upcoming.map(toRequestTask),
        });
    const content: StoredReview = {
      periodStart: new Date(now.getTime() - 7 * 86_400_000).toISOString(),
      periodEnd: now.toISOString(),
      counts,
      completed: reviewed("completed"),
      deferred: reviewed("deferred"),
      overdue: reviewed("overdue"),
      ...advice,
    };
    await this.db.query(
      `INSERT INTO recommendations (user_id, type, content, read_at)
       VALUES ($1, 'weekly', $2, CASE WHEN $3 THEN now() END)`,
      [userId, JSON.stringify(content), quiet],
    );
  }

  async latest(userId: string): Promise<WeeklyReview | null> {
    const result = await this.db.query<{
      recommendation_id: string;
      generated_at: Date;
      read_at: Date | null;
      content: StoredReview;
    }>(
      `SELECT recommendation_id, generated_at, read_at, content FROM recommendations
       WHERE user_id = $1 AND type = 'weekly' ORDER BY generated_at DESC LIMIT 1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.recommendation_id,
      generatedAt: row.generated_at.toISOString(),
      readAt: row.read_at?.toISOString() ?? null,
      ...row.content,
    };
  }

  async markRead(userId: string, reviewId: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE recommendations SET read_at = COALESCE(read_at, now())
       WHERE user_id = $1 AND recommendation_id = $2 AND type = 'weekly'`,
      [userId, reviewId],
    );
    return Boolean(result.rowCount);
  }

  private async advise(userId: string, timezone: string, request: WeeklyReviewRequest) {
    const fallback = { summary: null, suggestions: [], source: "fallback" as const, notice: WEEKLY_NOTICES.unavailable };
    const logId = await this.quota.consume(userId, timezone, "weekly");
    if (!logId) return fallback;
    try {
      return { ...(await this.ai.weeklyReview(request)), notice: null };
    } catch (error) {
      await this.quota.refund(logId);
      if (error instanceof AiUnavailableError) return fallback;
      throw error;
    }
  }
}
