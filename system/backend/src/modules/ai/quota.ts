import { type Db, withTransaction } from "../../db/pool.js";

export type QuotaGroup = "parse" | "recommend" | "reminders" | "weekly";
export type AiOperation = QuotaGroup | "evaluate";

const GROUP_OPERATIONS: Record<QuotaGroup, AiOperation[]> = {
  parse: ["parse", "evaluate"],
  recommend: ["recommend"],
  reminders: ["reminders"],
  weekly: ["weekly"],
};

const groupOf = (operation: AiOperation): QuotaGroup => (operation === "evaluate" ? "parse" : operation);

export class AiQuota {
  constructor(
    private readonly db: Db,
    private readonly dailyLimits: Record<QuotaGroup, number>,
  ) {}

  async consume(userId: string, timezone: string, operation: AiOperation): Promise<string | null> {
    const result = await withTransaction(this.db, async (tx) => {
      await tx.query("SELECT 1 FROM users WHERE user_id = $1 FOR UPDATE", [userId]);
      return tx.query<{ log_id: string }>(
        `INSERT INTO ai_usage_log (user_id, operation)
         SELECT $1, $2::text
         WHERE (SELECT count(*) FROM ai_usage_log
                WHERE user_id = $1 AND operation = ANY($5::text[])
                  AND created_at >= date_trunc('day', now() AT TIME ZONE $3) AT TIME ZONE $3) < $4
         RETURNING log_id`,
        [userId, operation, timezone, this.dailyLimits[groupOf(operation)], GROUP_OPERATIONS[groupOf(operation)]],
      );
    });
    return result.rows[0]?.log_id ?? null;
  }

  async refund(logId: string): Promise<void> {
    await this.db.query("DELETE FROM ai_usage_log WHERE log_id = $1", [logId]);
  }
}
