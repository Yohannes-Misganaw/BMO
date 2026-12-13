import { Router } from "express";
import { z } from "zod";
import type { Db, Queryable } from "../../db/pool.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";

export type Preferences = { dailyRecommendationTime: string; dailyFocusMinutes: number };

async function ensurePreferencesRow(q: Queryable, userId: string): Promise<void> {
  await q.query("INSERT INTO notification_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
}

export async function loadPreferences(q: Queryable, userId: string): Promise<Preferences> {
  const select = () =>
    q.query<{ daily_recommendation_time: string; daily_focus_minutes: number }>(
      `SELECT to_char(daily_recommendation_time, 'HH24:MI') AS daily_recommendation_time, daily_focus_minutes
       FROM notification_preferences WHERE user_id = $1`,
      [userId],
    );
  let result = await select();
  if (!result.rowCount) {
    await ensurePreferencesRow(q, userId);
    result = await select();
  }
  const row = result.rows[0]!;
  return { dailyRecommendationTime: row.daily_recommendation_time, dailyFocusMinutes: row.daily_focus_minutes };
}

const updateSchema = z
  .object({
    dailyRecommendationTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM")
      .optional(),
    dailyFocusMinutes: z.number().int().min(15).max(1440).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "At least one field is required");

export function preferenceRoutes(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json({ preferences: await loadPreferences(db, getAuth(res).userId) });
  });

  router.patch("/", async (req, res) => {
    const body = parseWith(updateSchema, req.body);
    const userId = getAuth(res).userId;
    await ensurePreferencesRow(db, userId);
    await db.query(
      `UPDATE notification_preferences SET
         daily_recommendation_time = COALESCE($2::time, daily_recommendation_time),
         daily_focus_minutes = COALESCE($3, daily_focus_minutes)
       WHERE user_id = $1`,
      [userId, body.dailyRecommendationTime ?? null, body.dailyFocusMinutes ?? null],
    );
    res.json({ preferences: await loadPreferences(db, userId) });
  });

  return router;
}
