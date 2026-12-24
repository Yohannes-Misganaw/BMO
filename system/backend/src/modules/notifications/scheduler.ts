import { type Db, withTransaction } from "../../db/pool.js";
import { reportError } from "../../lib/report-error.js";
import { type AiClient, AiUnavailableError } from "../ai/client.js";
import type { AiQuota } from "../ai/quota.js";
import { type PushSender, type RetryOptions, sendWithRetry } from "./push.js";
import { reminderMessage } from "./wording.js";

export const PLANNING_HORIZON_DAYS = 14;
export const MAX_PUSH_CYCLES = 5;
const FALLBACK_LEAD_MS = 24 * 3_600_000;
const PUSH_CLAIM = "5 minutes";
const MAX_GUIDANCE_LENGTH = 300;
const MIN_GAP_AFTER_DELIVERY_MS = 60 * 60_000;

type PlanRow = {
  task_id: string;
  user_id: string;
  version: string;
  title: string;
  due_at: Date;
  estimated_minutes: number | null;
  importance: number;
  priority_score: string;
  category_name: string;
  timezone: string;
  window_start: string;
  window_end: string;
  max_reminders: number;
};

type DeliveryRow = {
  reminder_id: string;
  user_id: string;
  title: string;
  due_at: Date | null;
  guidance: string | null;
  is_completed: boolean;
  in_window: boolean;
  timezone: string;
  window_start: string;
  window_end: string;
  channels: { in_app: boolean; push: boolean; browser: boolean };
  max_daily_reminders: number;
  delivered_today: number;
};

type PushRow = { reminder_id: string; user_id: string; task_id: string; title: string; message: string };

type PlannedReminder = { at: Date; guidance: string | null };

export type SchedulerOptions = { push: RetryOptions; batchSize: number };

const toAiTime = (value: string) => (value === "24:00" ? "23:59" : value);

export class ReminderScheduler {
  private current: Promise<void> | null = null;
  private stopping = false;

  constructor(
    private readonly db: Db,
    private readonly ai: AiClient,
    private readonly quota: AiQuota,
    private readonly pushSender: PushSender,
    private readonly options: SchedulerOptions,
  ) {}

  start(intervalMs: number, stopTimeoutMs = 10_000): () => Promise<void> {
    this.stopping = false;
    const handle = setInterval(() => void this.tick(), intervalMs);
    void this.tick();
    return async () => {
      this.stopping = true;
      clearInterval(handle);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([this.current, new Promise((resolve) => (timer = setTimeout(resolve, stopTimeoutMs)))]);
      clearTimeout(timer);
    };
  }

  tick(): Promise<void> {
    this.current ??= this.runOnce().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async runOnce(): Promise<void> {
    try {
      await this.planPending();
      await this.deliverDue();
      await this.sendPendingPush();
    } catch (error) {
      reportError("Reminder scheduler tick failed", error);
    }
  }

  async planPending(): Promise<number> {
    const horizon = `${PLANNING_HORIZON_DAYS} days`;
    await this.db.query(
      `INSERT INTO notification_preferences (user_id)
       SELECT DISTINCT user_id FROM tasks
       WHERE reminders_planned_at IS NULL AND NOT is_completed AND due_at > now() AND due_at < now() + $1::interval
       ON CONFLICT (user_id) DO NOTHING`,
      [horizon],
    );
    const candidates = await this.db.query<PlanRow>(
      `SELECT t.task_id, t.user_id, t.xmin::text AS version, t.title, t.due_at, t.estimated_minutes, t.importance,
              t.priority_score, c.name AS category_name, u.timezone,
              to_char(w.window_start, 'HH24:MI') AS window_start, to_char(w.window_end, 'HH24:MI') AS window_end,
              COALESCE(o.max_reminders_per_task, p.max_reminders_per_task) AS max_reminders
       FROM tasks t
       JOIN users u ON u.user_id = t.user_id
       JOIN categories c ON c.category_id = t.category_id
       JOIN notification_preferences p ON p.user_id = t.user_id
       LEFT JOIN category_notification_preferences o ON o.category_id = t.category_id
       CROSS JOIN LATERAL taps_planning_window(
         COALESCE(o.window_start, p.window_start), COALESCE(o.window_end, p.window_end), u.work_start, u.work_end) w
       WHERE t.reminders_planned_at IS NULL AND NOT t.is_completed
         AND u.account_status = 'active' AND u.deletion_scheduled_at IS NULL
         AND t.due_at > now() AND t.due_at < now() + $1::interval
       ORDER BY t.due_at
       LIMIT $2`,
      [horizon, this.options.batchSize],
    );
    let planned = 0;
    for (const row of candidates.rows) {
      if (this.stopping) break;
      try {
        if (await this.planTask(row)) planned += 1;
      } catch (error) {
        reportError("Planning reminders failed", error, `task ${row.task_id}`);
      }
    }
    return planned;
  }

  private async planTask(row: PlanRow): Promise<boolean> {
    const { reminders, source } = row.max_reminders > 0 ? await this.compose(row) : { reminders: [], source: "rules" };
    return withTransaction(this.db, async (tx) => {
      const claimed = await tx.query(
        `UPDATE tasks SET reminders_planned_at = now()
         WHERE task_id = $1 AND reminders_planned_at IS NULL AND xmin::text = $2`,
        [row.task_id, row.version],
      );
      if (!claimed.rowCount) return false;
      await tx.query("DELETE FROM reminders WHERE task_id = $1 AND status = 'scheduled'", [row.task_id]);
      const last = await tx.query<{ at: Date | null }>(
        "SELECT max(delivered_at) AS at FROM reminders WHERE task_id = $1",
        [row.task_id],
      );
      const earliest = (last.rows[0]?.at?.getTime() ?? 0) + MIN_GAP_AFTER_DELIVERY_MS;
      const kept = reminders.filter((r) => r.at.getTime() >= earliest);
      const closest = reminders.reduce<PlannedReminder | undefined>((best, r) => (!best || r.at > best.at ? r : best), undefined);
      if (kept.length === 0 && closest && earliest < row.due_at.getTime()) {
        kept.push({ at: new Date(earliest), guidance: closest.guidance });
      }
      for (const reminder of kept) {
        await tx.query(
          "INSERT INTO reminders (task_id, user_id, scheduled_at, guidance, source) VALUES ($1, $2, $3, $4, $5)",
          [row.task_id, row.user_id, reminder.at, reminder.guidance, source],
        );
      }
      return true;
    });
  }

  private async compose(row: PlanRow): Promise<{ reminders: PlannedReminder[]; source: "openai" | "rules" }> {
    const logId = await this.quota.consume(row.user_id, row.timezone, "reminders");
    if (logId) {
      try {
        const plan = await this.ai.planReminders({
          now: new Date().toISOString(),
          timezone: row.timezone,
          task: {
            title: row.title,
            dueAt: row.due_at.toISOString(),
            estimatedMinutes: row.estimated_minutes,
            importance: row.importance,
            priorityScore: Number(row.priority_score),
            category: row.category_name,
          },
          windowStart: toAiTime(row.window_start),
          windowEnd: toAiTime(row.window_end),
          maxReminders: row.max_reminders,
        });
        const now = Date.now();
        const reminders = plan.reminders
          .map((r) => ({ at: new Date(r.at), guidance: r.guidance?.slice(0, MAX_GUIDANCE_LENGTH) ?? null }))
          .filter((r) => r.at.getTime() > now - 60_000 && r.at < row.due_at)
          .slice(0, row.max_reminders);
        return { reminders, source: plan.source };
      } catch (error) {
        if (!(error instanceof AiUnavailableError)) reportError("Unexpected reminder planning error", error);
        await this.quota.refund(logId);
      }
    }
    return { reminders: await this.fallback(row), source: "rules" };
  }

  private async fallback(row: PlanRow): Promise<PlannedReminder[]> {
    const target = new Date(Math.max(row.due_at.getTime() - FALLBACK_LEAD_MS, Date.now() + 60_000));
    const fitted = await this.db.query<{ later: Date; earlier: Date }>(
      `SELECT taps_next_in_window($1, $2, $3::time, $4::time) AS later,
              taps_prev_in_window($1, $2, $3::time, $4::time) AS earlier`,
      [target, row.timezone, row.window_start, row.window_end],
    );
    const { later, earlier } = fitted.rows[0]!;
    if (later < row.due_at) return [{ at: later, guidance: null }];
    if (earlier.getTime() > Date.now()) return [{ at: earlier, guidance: null }];
    return [];
  }

  async deliverDue(): Promise<number> {
    return withTransaction(this.db, async (tx) => {
      const due = await tx.query<DeliveryRow>(
        `SELECT r.reminder_id, r.user_id, t.title, t.due_at, r.guidance, t.is_completed, u.timezone,
                to_char(COALESCE(o.window_start, p.window_start), 'HH24:MI') AS window_start,
                to_char(COALESCE(o.window_end, p.window_end), 'HH24:MI') AS window_end,
                (now() AT TIME ZONE u.timezone)::time >= COALESCE(o.window_start, p.window_start)
                  AND (now() AT TIME ZONE u.timezone)::time < COALESCE(o.window_end, p.window_end) AS in_window,
                COALESCE(o.channels, p.channels) AS channels, p.max_daily_reminders,
                (SELECT count(*)::int FROM reminders d
                 WHERE d.user_id = r.user_id
                   AND d.delivered_at >= date_trunc('day', now() AT TIME ZONE u.timezone) AT TIME ZONE u.timezone)
                  AS delivered_today
         FROM reminders r
         JOIN tasks t ON t.task_id = r.task_id
         JOIN users u ON u.user_id = r.user_id
         JOIN notification_preferences p ON p.user_id = r.user_id
         LEFT JOIN category_notification_preferences o ON o.category_id = t.category_id
         WHERE r.status IN ('scheduled', 'snoozed') AND r.scheduled_at <= now()
           AND u.account_status = 'active' AND u.deletion_scheduled_at IS NULL
         ORDER BY r.scheduled_at
         LIMIT $1
         FOR UPDATE OF r SKIP LOCKED`,
        [this.options.batchSize],
      );
      const deliveredSoFar = new Map<string, number>();
      let delivered = 0;
      for (const row of due.rows) {
        const count = deliveredSoFar.get(row.user_id) ?? row.delivered_today;
        if (row.is_completed || !row.due_at) {
          await tx.query("DELETE FROM reminders WHERE reminder_id = $1", [row.reminder_id]);
        } else if (!row.in_window) {
          await tx.query(
            "UPDATE reminders SET scheduled_at = taps_next_in_window(now(), $2, $3::time, $4::time) WHERE reminder_id = $1",
            [row.reminder_id, row.timezone, row.window_start, row.window_end],
          );
        } else if (count >= row.max_daily_reminders) {
          await tx.query(
            `UPDATE reminders SET scheduled_at = taps_next_in_window(
               (date_trunc('day', now() AT TIME ZONE $2) + interval '1 day') AT TIME ZONE $2, $2, $3::time, $4::time)
             WHERE reminder_id = $1`,
            [row.reminder_id, row.timezone, row.window_start, row.window_end],
          );
        } else {
          const message = reminderMessage(row.title, row.due_at, new Date(), row.timezone, row.guidance);
          await tx.query(
            `UPDATE reminders SET status = 'delivered', delivered_at = now(), read_at = NULL, snoozed_until = NULL,
               message = $2, delivered_channels = $3, push_cycles = 0, push_claimed_until = NULL, last_error = NULL,
               push_pending = $4 AND EXISTS (SELECT 1 FROM push_devices WHERE user_id = $5)
             WHERE reminder_id = $1`,
            [
              row.reminder_id,
              message,
              JSON.stringify(row.channels),
              row.channels.push && this.pushSender.configured,
              row.user_id,
            ],
          );
          deliveredSoFar.set(row.user_id, count + 1);
          delivered += 1;
        }
      }
      return delivered;
    });
  }

  async sendPendingPush(): Promise<number> {
    const claimed = await this.db.query<PushRow>(
      `UPDATE reminders r SET push_claimed_until = now() + $2::interval
       FROM tasks t
       WHERE t.task_id = r.task_id AND r.reminder_id IN (
         SELECT p.reminder_id FROM reminders p
         JOIN users u ON u.user_id = p.user_id
         WHERE p.push_pending AND p.status = 'delivered' AND (p.push_claimed_until IS NULL OR p.push_claimed_until < now())
           AND u.account_status = 'active' AND u.deletion_scheduled_at IS NULL
         ORDER BY p.delivered_at
         LIMIT $1
         FOR UPDATE OF p SKIP LOCKED)
       RETURNING r.reminder_id, r.user_id, r.task_id, t.title, r.message`,
      [this.options.batchSize, PUSH_CLAIM],
    );
    let sent = 0;
    for (const row of claimed.rows) {
      if (this.stopping) {
        await this.db.query("UPDATE reminders SET push_claimed_until = NULL WHERE reminder_id = $1", [row.reminder_id]);
        continue;
      }
      const devices = await this.db.query<{ token: string }>("SELECT token FROM push_devices WHERE user_id = $1", [
        row.user_id,
      ]);
      if (!devices.rowCount) {
        await this.db.query("UPDATE reminders SET push_pending = false, push_claimed_until = NULL WHERE reminder_id = $1", [
          row.reminder_id,
        ]);
        continue;
      }
      const result = await sendWithRetry(
        this.pushSender,
        devices.rows.map((d) => d.token),
        { title: row.title, body: row.message, data: { reminderId: row.reminder_id, taskId: row.task_id } },
        this.options.push,
      );
      if (result.ok) {
        await this.db.query(
          "UPDATE reminders SET push_pending = false, push_claimed_until = NULL, last_error = NULL WHERE reminder_id = $1",
          [row.reminder_id],
        );
        sent += 1;
      } else {
        await this.db.query(
          `UPDATE reminders SET push_cycles = push_cycles + 1, last_error = $2, push_claimed_until = NULL,
             push_pending = push_pending AND push_cycles + 1 < $3
           WHERE reminder_id = $1`,
          [row.reminder_id, result.error, MAX_PUSH_CYCLES],
        );
      }
    }
    return sent;
  }
}
