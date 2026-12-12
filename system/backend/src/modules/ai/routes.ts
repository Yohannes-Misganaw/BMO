import { Router } from "express";
import { z } from "zod";
import type { Db } from "../../db/pool.js";
import { HttpError, tooManyRequests } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import type { TaskService } from "../tasks/service.js";
import { type AiClient, AiUnavailableError } from "./client.js";

const parseSchema = z.object({ text: z.string().trim().min(1).max(500) });

export function aiRoutes(db: Db, ai: AiClient, tasks: TaskService, dailyQuota: number): Router {
  const router = Router();

  const consumeQuota = async (userId: string, timezone: string, operation: string): Promise<string> => {
    const result = await db.query<{ log_id: string }>(
      `INSERT INTO ai_usage_log (user_id, operation)
       SELECT $1, $2
       WHERE (SELECT count(*) FROM ai_usage_log
              WHERE user_id = $1
                AND created_at >= date_trunc('day', now() AT TIME ZONE $3) AT TIME ZONE $3) < $4
       RETURNING log_id`,
      [userId, operation, timezone, dailyQuota],
    );
    if (!result.rows[0]) throw tooManyRequests("Daily AI quota reached. Try again tomorrow or use the form.");
    return result.rows[0].log_id;
  };

  router.post("/parse", async (req, res) => {
    const { text } = parseWith(parseSchema, req.body);
    const auth = getAuth(res);
    const logId = await consumeQuota(auth.userId, auth.timezone, "parse");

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
        await db.query("DELETE FROM ai_usage_log WHERE log_id = $1", [logId]);
        throw new HttpError(503, "ai_unavailable", "AI service is temporarily unavailable. Use the form instead.");
      }
      throw error;
    }
  });

  return router;
}
