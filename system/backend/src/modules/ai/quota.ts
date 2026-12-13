import { type Db, withTransaction } from "../../db/pool.js";

export type AiOperation = "parse" | "recommend" | "reminders";

export class AiQuota {
  constructor(
    private readonly db: Db,
    private readonly dailyLimits: Record<AiOperation, number>,
  ) {}

  async consume(userId: string, timezone: string, operation: AiOperation): Promise<string | null> {
    const result = await withTransaction(this.db, async (tx) => {
      await tx.query("SELECT 1 FROM users WHERE user_id = $1 FOR UPDATE", [userId]);
      return tx.query<{ log_id: string }>(
        `INSERT INTO ai_usage_log (user_id, operation)
         SELECT $1, $2::text
         WHERE (SELECT count(*) FROM ai_usage_log
                WHERE user_id = $1 AND operation = $2::text
                  AND created_at >= date_trunc('day', now() AT TIME ZONE $3) AT TIME ZONE $3) < $4
         RETURNING log_id`,
        [userId, operation, timezone, this.dailyLimits[operation]],
      );
    });
    return result.rows[0]?.log_id ?? null;
  }

  async refund(logId: string): Promise<void> {
    await this.db.query("DELETE FROM ai_usage_log WHERE log_id = $1", [logId]);
  }
}
