import { Router } from "express";
import { z } from "zod";
import type { Db } from "../../db/pool.js";
import { notFound } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import { loadStats } from "./stats.js";
import type { WeeklyReviewService } from "./weekly.js";

export function insightRoutes(db: Db, weekly: WeeklyReviewService): Router {
  const router = Router();

  router.get("/stats", async (req, res) => {
    const period = parseWith(z.enum(["week", "month"]).default("week"), req.query.period);
    const { userId, timezone } = getAuth(res);
    res.json({ stats: await loadStats(db, userId, timezone, period) });
  });

  router.get("/weekly-review", async (_req, res) => {
    res.json({ review: await weekly.latest(getAuth(res).userId) });
  });

  router.post("/weekly-review/:reviewId/read", async (req, res) => {
    const reviewId = parseWith(z.string().uuid(), req.params.reviewId);
    if (!(await weekly.markRead(getAuth(res).userId, reviewId))) throw notFound("Weekly review not found");
    res.status(204).end();
  });

  return router;
}
