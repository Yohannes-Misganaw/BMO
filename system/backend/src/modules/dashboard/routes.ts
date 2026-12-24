import { Router } from "express";
import type { Db } from "../../db/pool.js";
import { getAuth } from "../../middleware/auth.js";
import type { TaskService } from "../tasks/service.js";
import type { WeeklyReviewService } from "../insights/weekly.js";
import type { RecommendationService } from "./recommendations.js";

const UPCOMING_LIMIT = 10;

export function dashboardRoutes(db: Db, tasks: TaskService, recommendations: RecommendationService, weekly: WeeklyReviewService): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const { userId, timezone } = getAuth(res);
    const counts = await db.query<{
      pending: number;
      completed_today: number;
      overdue: number;
      upcoming: number;
      total: number;
    }>(
      `SELECT count(*) FILTER (WHERE NOT is_completed)::int AS pending,
              count(*) FILTER (WHERE is_completed AND completed_at >=
                date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2)::int AS completed_today,
              count(*) FILTER (WHERE NOT is_completed AND due_at < now())::int AS overdue,
              count(*) FILTER (WHERE NOT is_completed
                AND due_at >= (date_trunc('day', now() AT TIME ZONE $2) + interval '1 day') AT TIME ZONE $2
                AND due_at < (date_trunc('day', now() AT TIME ZONE $2) + interval '8 days') AT TIME ZONE $2)::int
                AS upcoming,
              count(*)::int AS total
       FROM tasks WHERE user_id = $1`,
      [userId, timezone],
    );
    const [upcoming, latest, weeklyReview] = await Promise.all([
      tasks.list(userId, timezone, {
        view: "upcoming",
        sort: "due",
        order: "asc",
        limit: UPCOMING_LIMIT,
        offset: 0,
      }),
      recommendations.latest(userId),
      weekly.latest(userId),
    ]);
    const c = counts.rows[0]!;
    res.json({
      counts: {
        pending: c.pending,
        completedToday: c.completed_today,
        overdue: c.overdue,
        upcoming: c.upcoming,
        total: c.total,
      },
      upcoming: upcoming.tasks,
      recommendation: latest,
      recommendationDue: await recommendations.isDue(userId, timezone, latest),
      weeklyReview,
    });
  });

  return router;
}

export function recommendationRoutes(recommendations: RecommendationService): Router {
  const router = Router();

  router.get("/daily", async (_req, res) => {
    const { userId, timezone } = getAuth(res);
    const latest = await recommendations.latest(userId);
    res.json({ recommendation: latest, due: await recommendations.isDue(userId, timezone, latest) });
  });

  router.post("/daily", async (_req, res) => {
    const { userId, timezone } = getAuth(res);
    res.status(201).json({ recommendation: await recommendations.generate(userId, timezone) });
  });

  return router;
}
