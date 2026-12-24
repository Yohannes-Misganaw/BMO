import { Router } from "express";
import { z } from "zod";
import { type Db, type Queryable, withTransaction } from "../../db/pool.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";

export type Channels = { inApp: boolean; push: boolean; browser: boolean };

export type Preferences = {
  dailyRecommendationTime: string;
  dailyFocusMinutes: number;
  weeklyReviewDay: number;
  weeklyReviewTime: string;
  windowStart: string;
  windowEnd: string;
  maxRemindersPerTask: number;
  maxDailyReminders: number;
  channels: Channels;
};

export type CategoryOverride = {
  categoryId: string;
  windowStart: string | null;
  windowEnd: string | null;
  maxRemindersPerTask: number | null;
  channels: Channels | null;
};

type WireChannels = { in_app: boolean; push: boolean; browser: boolean };

type PreferenceRow = {
  daily_recommendation_time: string;
  daily_focus_minutes: number;
  weekly_review_day: number;
  weekly_review_time: string;
  window_start: string;
  window_end: string;
  max_reminders_per_task: number;
  max_daily_reminders: number;
  channels: WireChannels;
};

type OverrideRow = {
  category_id: string;
  window_start: string | null;
  window_end: string | null;
  max_reminders_per_task: number | null;
  channels: WireChannels | null;
};

export const toChannels = (wire: WireChannels): Channels => ({
  inApp: wire.in_app,
  push: wire.push,
  browser: wire.browser,
});

const toWire = (channels: Channels): WireChannels => ({
  in_app: channels.inApp,
  push: channels.push,
  browser: channels.browser,
});

async function ensurePreferencesRow(q: Queryable, userId: string): Promise<void> {
  await q.query("INSERT INTO notification_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
}

export async function loadPreferences(q: Queryable, userId: string): Promise<Preferences> {
  const select = () =>
    q.query<PreferenceRow>(
      `SELECT to_char(daily_recommendation_time, 'HH24:MI') AS daily_recommendation_time, daily_focus_minutes,
              weekly_review_day, to_char(weekly_review_time, 'HH24:MI') AS weekly_review_time,
              to_char(window_start, 'HH24:MI') AS window_start, to_char(window_end, 'HH24:MI') AS window_end,
              max_reminders_per_task, max_daily_reminders, channels
       FROM notification_preferences WHERE user_id = $1`,
      [userId],
    );
  let result = await select();
  if (!result.rowCount) {
    await ensurePreferencesRow(q, userId);
    result = await select();
  }
  const row = result.rows[0]!;
  return {
    dailyRecommendationTime: row.daily_recommendation_time,
    dailyFocusMinutes: row.daily_focus_minutes,
    weeklyReviewDay: row.weekly_review_day,
    weeklyReviewTime: row.weekly_review_time,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    maxRemindersPerTask: row.max_reminders_per_task,
    maxDailyReminders: row.max_daily_reminders,
    channels: toChannels(row.channels),
  };
}

async function loadOverrides(q: Queryable, userId: string): Promise<CategoryOverride[]> {
  const result = await q.query<OverrideRow>(
    `SELECT o.category_id, to_char(o.window_start, 'HH24:MI') AS window_start,
            to_char(o.window_end, 'HH24:MI') AS window_end, o.max_reminders_per_task, o.channels
     FROM category_notification_preferences o JOIN categories c ON c.category_id = o.category_id
     WHERE o.user_id = $1 ORDER BY lower(c.name)`,
    [userId],
  );
  return result.rows.map((row) => ({
    categoryId: row.category_id,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    maxRemindersPerTask: row.max_reminders_per_task,
    channels: row.channels ? toChannels(row.channels) : null,
  }));
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");
const endTime = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "Use 24-hour HH:MM, or 24:00 for midnight");
const channelsSchema = z.object({ inApp: z.boolean(), push: z.boolean(), browser: z.boolean() });
const WINDOW_ORDER = "The delivery window must start before it ends";

const updateSchema = z
  .object({
    dailyRecommendationTime: time.optional(),
    dailyFocusMinutes: z.number().int().min(15).max(1440).optional(),
    weeklyReviewDay: z.number().int().min(0).max(6).optional(),
    weeklyReviewTime: time.optional(),
    windowStart: time.optional(),
    windowEnd: endTime.optional(),
    maxRemindersPerTask: z.number().int().min(0).max(5).optional(),
    maxDailyReminders: z.number().int().min(0).max(50).optional(),
    channels: channelsSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "At least one field is required");

const overrideSchema = z
  .object({
    windowStart: time.nullable(),
    windowEnd: endTime.nullable(),
    maxRemindersPerTask: z.number().int().min(0).max(5).nullable(),
    channels: channelsSchema.nullable(),
  })
  .refine((v) => (v.windowStart === null) === (v.windowEnd === null), "Set both window times or neither")
  .refine((v) => v.windowStart === null || v.windowEnd === null || v.windowStart < v.windowEnd, WINDOW_ORDER);

const categoryIdSchema = z.string().uuid();

export async function markUnplanned(q: Queryable, userId: string, categoryId?: string): Promise<void> {
  await q.query(
    `UPDATE tasks SET reminders_planned_at = NULL
     WHERE user_id = $1 AND NOT is_completed AND ($2::uuid IS NULL OR category_id = $2)`,
    [userId, categoryId ?? null],
  );
}

export function preferenceRoutes(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const userId = getAuth(res).userId;
    res.json({ preferences: await loadPreferences(db, userId), categoryOverrides: await loadOverrides(db, userId) });
  });

  router.patch("/", async (req, res) => {
    const body = parseWith(updateSchema, req.body);
    const userId = getAuth(res).userId;
    const preferences = await withTransaction(db, async (tx) => {
      await ensurePreferencesRow(tx, userId);
      await tx.query("SELECT 1 FROM notification_preferences WHERE user_id = $1 FOR UPDATE", [userId]);
      const current = await loadPreferences(tx, userId);
      const windowStart = body.windowStart ?? current.windowStart;
      const windowEnd = body.windowEnd ?? current.windowEnd;
      if (windowStart >= windowEnd) throw badRequest(WINDOW_ORDER);
      await tx.query(
        `UPDATE notification_preferences SET
           daily_recommendation_time = $2::time, daily_focus_minutes = $3, window_start = $4::time,
           window_end = $5::time, max_reminders_per_task = $6, max_daily_reminders = $7, channels = $8,
           weekly_review_day = $9, weekly_review_time = $10::time
         WHERE user_id = $1`,
        [
          userId,
          body.dailyRecommendationTime ?? current.dailyRecommendationTime,
          body.dailyFocusMinutes ?? current.dailyFocusMinutes,
          windowStart,
          windowEnd,
          body.maxRemindersPerTask ?? current.maxRemindersPerTask,
          body.maxDailyReminders ?? current.maxDailyReminders,
          JSON.stringify(toWire(body.channels ?? current.channels)),
          body.weeklyReviewDay ?? current.weeklyReviewDay,
          body.weeklyReviewTime ?? current.weeklyReviewTime,
        ],
      );
      const timingChanged =
        windowStart !== current.windowStart ||
        windowEnd !== current.windowEnd ||
        (body.maxRemindersPerTask ?? current.maxRemindersPerTask) !== current.maxRemindersPerTask;
      if (timingChanged) await markUnplanned(tx, userId);
      return loadPreferences(tx, userId);
    });
    res.json({ preferences });
  });

  router.post("/notifications/reset", async (_req, res) => {
    const userId = getAuth(res).userId;
    const preferences = await withTransaction(db, async (tx) => {
      await ensurePreferencesRow(tx, userId);
      await tx.query(
        `UPDATE notification_preferences SET
           window_start = DEFAULT, window_end = DEFAULT, max_reminders_per_task = DEFAULT,
           max_daily_reminders = DEFAULT, channels = DEFAULT
         WHERE user_id = $1`,
        [userId],
      );
      await tx.query("DELETE FROM category_notification_preferences WHERE user_id = $1", [userId]);
      await markUnplanned(tx, userId);
      return loadPreferences(tx, userId);
    });
    res.json({ preferences, categoryOverrides: [] });
  });

  router.put("/categories/:categoryId", async (req, res) => {
    const categoryId = parseWith(categoryIdSchema, req.params.categoryId);
    const body = parseWith(overrideSchema, req.body);
    const userId = getAuth(res).userId;
    const owned = await db.query("SELECT 1 FROM categories WHERE category_id = $1 AND user_id = $2", [categoryId, userId]);
    if (!owned.rowCount) throw notFound("Category not found");
    await withTransaction(db, async (tx) => {
      const previous = await tx.query<{ timing: string }>(
        `SELECT concat_ws('|', window_start, window_end, max_reminders_per_task) AS timing
         FROM category_notification_preferences WHERE category_id = $1 FOR UPDATE`,
        [categoryId],
      );
      const saved = await tx.query<{ timing: string }>(
        `INSERT INTO category_notification_preferences
           (category_id, user_id, window_start, window_end, max_reminders_per_task, channels)
         VALUES ($1, $2, $3::time, $4::time, $5, $6)
         ON CONFLICT (category_id) DO UPDATE SET
           window_start = EXCLUDED.window_start, window_end = EXCLUDED.window_end,
           max_reminders_per_task = EXCLUDED.max_reminders_per_task, channels = EXCLUDED.channels
         RETURNING concat_ws('|', window_start, window_end, max_reminders_per_task) AS timing`,
        [
          categoryId,
          userId,
          body.windowStart,
          body.windowEnd,
          body.maxRemindersPerTask,
          body.channels ? JSON.stringify(toWire(body.channels)) : null,
        ],
      );
      if ((previous.rows[0]?.timing ?? "") !== saved.rows[0]!.timing) await markUnplanned(tx, userId, categoryId);
    });
    res.json({ categoryOverrides: await loadOverrides(db, userId) });
  });

  router.delete("/categories/:categoryId", async (req, res) => {
    const categoryId = parseWith(categoryIdSchema, req.params.categoryId);
    const userId = getAuth(res).userId;
    await withTransaction(db, async (tx) => {
      const removed = await tx.query<{ timing: string }>(
        `DELETE FROM category_notification_preferences WHERE category_id = $1 AND user_id = $2
         RETURNING concat_ws('|', window_start, window_end, max_reminders_per_task) AS timing`,
        [categoryId, userId],
      );
      if (!removed.rowCount) throw notFound("No override for this category");
      if (removed.rows[0]!.timing) await markUnplanned(tx, userId, categoryId);
    });
    res.status(204).end();
  });

  return router;
}
