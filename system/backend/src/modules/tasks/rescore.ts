import type { Db } from "../../db/pool.js";
import { type AiClient, AiUnavailableError } from "../ai/client.js";

export const RESCORE_AFTER = "1 hour";
const BATCH_SIZE = 500;

type Row = {
  task_id: string;
  version: string;
  importance: number;
  due_at: Date | null;
  estimated_minutes: number | null;
  rate: number | null;
};

export async function rescoreStaleTasks(db: Db, ai: AiClient, userId: string | null = null): Promise<number> {
  let rescored = 0;
  for (;;) {
    const stale = await db.query<Row>(
      `WITH stale AS (
         SELECT task_id, xmin::text AS version, user_id, category_id, importance, due_at, estimated_minutes
         FROM tasks
         WHERE NOT is_completed AND NOT priority_overridden AND scored_at < now() - $1::interval
           AND ($3::uuid IS NULL OR user_id = $3)
         ORDER BY scored_at LIMIT $2
       ), rates AS (
         SELECT t.category_id, (count(*) FILTER (WHERE t.is_completed))::float / count(*) AS rate
         FROM tasks t
         WHERE t.category_id IN (SELECT category_id FROM stale) AND t.created_at > now() - interval '30 days'
         GROUP BY t.category_id
       )
       SELECT s.task_id, s.version, s.importance, s.due_at, s.estimated_minutes, r.rate
       FROM stale s LEFT JOIN rates r ON r.category_id = s.category_id`,
      [RESCORE_AFTER, BATCH_SIZE, userId],
    );
    if (!stale.rows.length) return rescored;

    let scores: Map<string, number>;
    try {
      scores = await ai.scorePriorities({
        now: new Date().toISOString(),
        items: stale.rows.map((r) => ({
          id: r.task_id,
          importance: r.importance,
          dueAt: r.due_at?.toISOString() ?? null,
          estimatedMinutes: r.estimated_minutes,
          categoryCompletionRate: r.rate,
        })),
      });
    } catch (error) {
      if (error instanceof AiUnavailableError) return rescored;
      throw error;
    }

    const updated = await db.query(
      `UPDATE tasks t SET priority_score = s.score, scored_at = now()
       FROM jsonb_to_recordset($1::jsonb) AS s(id uuid, version text, score numeric)
       WHERE t.task_id = s.id AND t.xmin::text = s.version`,
      [JSON.stringify(stale.rows.map((r) => ({ id: r.task_id, version: r.version, score: scores.get(r.task_id) })))],
    );
    rescored += updated.rowCount ?? 0;
    if (!updated.rowCount || stale.rows.length < BATCH_SIZE) return rescored;
  }
}
