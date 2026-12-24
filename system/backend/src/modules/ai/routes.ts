import { Router } from "express";
import { z } from "zod";
import type { Db } from "../../db/pool.js";
import { HttpError, tooManyRequests } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import type { TaskService } from "../tasks/service.js";
import { type AiClient, AiUnavailableError } from "./client.js";
import type { AiQuota } from "./quota.js";

const evaluateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).nullish(),
  dueAt: z.coerce.date().nullish(),
  estimatedMinutes: z.number().int().positive().max(100_000).nullish(),
});

const parseSchema = z.object({ text: z.string().trim().min(1).max(500) });

export function aiRoutes(db: Db, ai: AiClient, tasks: TaskService, quota: AiQuota): Router {
  const router = Router();

  router.post("/parse", async (req, res) => {
    const { text } = parseWith(parseSchema, req.body);
    const auth = getAuth(res);
    const logId = await quota.consume(auth.userId, auth.timezone, "parse");
    if (!logId) throw tooManyRequests("Daily AI quota reached. Try again tomorrow or use the form.");

    const categories = await db.query<{ category_id: string; name: string }>(
      "SELECT category_id, name FROM categories WHERE user_id = $1 ORDER BY is_default DESC, created_at",
      [auth.userId],
    );

    try {
      const parsed = await ai.parse({
        text,
        now: new Date().toISOString(),
        timezone: auth.timezone,
        categories: categories.rows.map((c) => c.name),
      });
      const category =
        categories.rows.find((c) => c.name.toLowerCase() === parsed.category.toLowerCase()) ??
        categories.rows.find((c) => c.name === "Personal") ??
        categories.rows[0]!;
      const priorityScore = await tasks.computePriority(auth.userId, {
        importance: parsed.importance,
        dueAt: parsed.dueAt ? new Date(parsed.dueAt) : null,
        estimatedMinutes: parsed.estimatedMinutes,
        category: { id: category.category_id, name: category.name },
      });
      res.json({
        suggestion: {
          title: parsed.title,
          description: parsed.description,
          dueAt: parsed.dueAt,
          estimatedMinutes: parsed.estimatedMinutes,
          importance: parsed.importance,
          tags: parsed.tags,
          categoryId: category.category_id,
          categoryName: category.name,
          priorityScore,
          source: parsed.source,
        },
      });
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        await quota.refund(logId);
        throw new HttpError(503, "ai_unavailable", "AI service is temporarily unavailable. Use the form instead.");
      }
      throw error;
    }
  });

  router.post("/evaluate", async (req, res) => {
    const body = parseWith(evaluateSchema, req.body);
    const { userId, timezone } = getAuth(res);
    const logId = await quota.consume(userId, timezone, "evaluate");
    if (!logId) throw tooManyRequests("Daily AI quota reached. Your category and priority stay as they are.");
    try {
      const proposal = await tasks.evaluate(userId, timezone, {
        title: body.title,
        description: body.description ?? null,
        dueAt: body.dueAt ?? null,
        estimatedMinutes: body.estimatedMinutes ?? null,
      });
      res.json({ proposal });
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        await quota.refund(logId);
        throw new HttpError(503, "ai_unavailable", "Re-evaluation is temporarily unavailable. Nothing was changed.");
      }
      throw error;
    }
  });

  return router;
}
