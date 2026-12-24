import { Router } from "express";
import { z } from "zod";
import type { Db } from "../../db/pool.js";
import { badRequest, conflict, notFound } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import { toChannels } from "../dashboard/preferences.js";
import { reminderMessage } from "./wording.js";

const NOTIFICATION_LIMIT = 50;
const MAX_SNOOZE_DAYS = 365;

type NotificationRow = {
  reminder_id: string;
  task_id: string;
  title: string;
  due_at: Date | null;
  is_completed: boolean;
  message: string | null;
  source: "openai" | "rules";
  delivered_at: Date;
  read_at: Date | null;
  delivered_channels: { in_app: boolean; push: boolean; browser: boolean } | null;
};

const toNotification = (row: NotificationRow) => ({
  id: row.reminder_id,
  task: { id: row.task_id, title: row.title, dueAt: row.due_at?.toISOString() ?? null, isCompleted: row.is_completed },
  message: row.message ?? "",
  source: row.source,
  deliveredAt: row.delivered_at.toISOString(),
  readAt: row.read_at?.toISOString() ?? null,
  channels: toChannels(row.delivered_channels ?? { in_app: true, push: false, browser: false }),
});

const idSchema = z.string().uuid();
const listQuery = z.object({ before: z.string().datetime({ offset: true }).optional() });
const readSchema = z.object({ ids: z.array(z.string().uuid()).max(200).optional() });
const snoozeSchema = z.union([
  z.object({ preset: z.enum(["15m", "1h", "morning"]) }),
  z.object({ until: z.string().datetime({ offset: true }) }),
]);
const scheduledQuery = z.object({ taskId: z.string().uuid().optional() });
const SCHEDULED_LIMIT = 200;
const deviceSchema = z.object({
  token: z.string().trim().min(1).max(4096),
  platform: z.enum(["android", "ios", "macos", "windows", "linux"]),
});

export function notificationRoutes(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const userId = getAuth(res).userId;
    const { before } = parseWith(listQuery, req.query);
    const result = await db.query<NotificationRow>(
      `SELECT r.reminder_id, r.task_id, t.title, t.due_at, t.is_completed, r.message, r.source, r.delivered_at,
              r.read_at, r.delivered_channels
       FROM reminders r JOIN tasks t ON t.task_id = r.task_id
       WHERE r.user_id = $1 AND r.status = 'delivered'
         AND ($2::timestamptz IS NULL OR r.delivered_at < $2)
       ORDER BY r.delivered_at DESC
       LIMIT ${NOTIFICATION_LIMIT + 1}`,
      [userId, before ?? null],
    );
    const page = result.rows.slice(0, NOTIFICATION_LIMIT);
    const unread = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM reminders
       WHERE user_id = $1 AND status = 'delivered' AND read_at IS NULL
         AND COALESCE((delivered_channels->>'in_app')::boolean, true)`,
      [userId],
    );
    res.json({
      notifications: page.map(toNotification),
      unreadCount: unread.rows[0]!.n,
      hasMore: result.rows.length > NOTIFICATION_LIMIT,
    });
  });

  router.post("/read", async (req, res) => {
    const { ids } = parseWith(readSchema, req.body ?? {});
    await db.query(
      `UPDATE reminders SET read_at = now()
       WHERE user_id = $1 AND status = 'delivered' AND read_at IS NULL AND ($2::uuid[] IS NULL OR reminder_id = ANY($2))`,
      [getAuth(res).userId, ids ?? null],
    );
    res.status(204).end();
  });

  router.post("/:id/snooze", async (req, res) => {
    const id = parseWith(idSchema, req.params.id);
    const body = parseWith(snoozeSchema, req.body);
    const { userId, timezone } = getAuth(res);
    let until: Date | null = null;
    if ("until" in body) {
      until = new Date(body.until);
      if (until.getTime() <= Date.now() + 60_000) throw badRequest("Pick a time at least a minute from now");
      if (until.getTime() > Date.now() + MAX_SNOOZE_DAYS * 86_400_000) throw badRequest("Pick a time within the next year");
    }
    const result = await db.query<{ snoozed_until: Date }>(
      `WITH target AS (
         SELECT CASE $3::text
           WHEN '15m' THEN now() + interval '15 minutes'
           WHEN '1h' THEN now() + interval '1 hour'
           WHEN 'morning' THEN (CASE WHEN (now() AT TIME ZONE $5)::time < COALESCE(o.window_start, p.window_start)
                                     THEN (now() AT TIME ZONE $5)::date + COALESCE(o.window_start, p.window_start)
                                     ELSE (now() AT TIME ZONE $5)::date + 1 + COALESCE(o.window_start, p.window_start)
                                END) AT TIME ZONE $5
           ELSE $4::timestamptz END AS at
         FROM reminders x
         JOIN tasks t ON t.task_id = x.task_id
         JOIN notification_preferences p ON p.user_id = x.user_id
         LEFT JOIN category_notification_preferences o ON o.category_id = t.category_id
         WHERE x.reminder_id = $1 AND x.user_id = $2
       )
       UPDATE reminders r SET status = 'snoozed', snoozed_until = target.at, scheduled_at = target.at,
         read_at = COALESCE(r.read_at, now()), push_pending = false
       FROM target
       WHERE r.reminder_id = $1 AND r.user_id = $2 AND r.status = 'delivered'
       RETURNING r.snoozed_until`,
      [id, userId, "preset" in body ? body.preset : null, until, timezone],
    );
    if (!result.rowCount) throw notFound("Notification not found");
    res.json({ snoozedUntil: result.rows[0]!.snoozed_until.toISOString() });
  });

  router.post("/:id/dismiss", async (req, res) => {
    const id = parseWith(idSchema, req.params.id);
    const result = await db.query(
      `UPDATE reminders SET status = 'dismissed', read_at = COALESCE(read_at, now()), push_pending = false
       WHERE reminder_id = $1 AND user_id = $2 AND status IN ('delivered', 'snoozed')`,
      [id, getAuth(res).userId],
    );
    if (!result.rowCount) throw notFound("Notification not found");
    res.status(204).end();
  });

  return router;
}

export function reminderRoutes(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const { taskId } = parseWith(scheduledQuery, req.query);
    const { userId, timezone } = getAuth(res);
    const result = await db.query<{
      reminder_id: string;
      task_id: string;
      scheduled_at: Date;
      status: string;
      guidance: string | null;
      title: string;
      due_at: Date | null;
      push: boolean;
    }>(
      `SELECT r.reminder_id, r.task_id, r.scheduled_at, r.status, r.guidance, t.title, t.due_at,
              COALESCE((COALESCE(o.channels, p.channels)->>'push')::boolean, false) AS push
       FROM reminders r
       JOIN tasks t ON t.task_id = r.task_id
       JOIN notification_preferences p ON p.user_id = r.user_id
       LEFT JOIN category_notification_preferences o ON o.category_id = t.category_id
       WHERE r.user_id = $1 AND ($2::uuid IS NULL OR r.task_id = $2) AND r.status IN ('scheduled', 'snoozed')
       ORDER BY r.scheduled_at LIMIT ${SCHEDULED_LIMIT}`,
      [userId, taskId ?? null],
    );
    const limits = await db.query<{ max_daily_reminders: number; delivered_today: number }>(
      `SELECT p.max_daily_reminders,
              (SELECT count(*)::int FROM reminders d
               WHERE d.user_id = p.user_id
                 AND d.delivered_at >= date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2) AS delivered_today
       FROM notification_preferences p WHERE p.user_id = $1`,
      [userId, timezone],
    );
    res.json({
      reminders: result.rows.map((r) => ({
        id: r.reminder_id,
        taskId: r.task_id,
        title: r.title,
        dueAt: r.due_at?.toISOString() ?? null,
        scheduledAt: r.scheduled_at.toISOString(),
        status: r.status,
        push: r.push,
        message: r.due_at ? reminderMessage(r.title, r.due_at, r.scheduled_at, timezone, r.guidance) : null,
      })),
      maxDailyReminders: limits.rows[0]?.max_daily_reminders ?? 0,
      deliveredToday: limits.rows[0]?.delivered_today ?? 0,
    });
  });

  return router;
}

export function deviceRoutes(db: Db): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const { token, platform } = parseWith(deviceSchema, req.body);
    const saved = await db.query(
      `INSERT INTO push_devices (token, user_id, platform) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET platform = EXCLUDED.platform, last_seen_at = now()
       WHERE push_devices.user_id = EXCLUDED.user_id`,
      [token, getAuth(res).userId, platform],
    );
    if (!saved.rowCount) throw conflict("This device is registered to another account. Sign out there first.");
    res.status(204).end();
  });

  router.delete("/:token", async (req, res) => {
    const token = parseWith(deviceSchema.shape.token, req.params.token);
    await db.query("DELETE FROM push_devices WHERE token = $1 AND user_id = $2", [token, getAuth(res).userId]);
    res.status(204).end();
  });

  return router;
}
