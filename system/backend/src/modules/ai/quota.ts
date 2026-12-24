import { type Db, type Queryable, withTransaction } from "../../db/pool.js";

export type QuotaGroup = "parse" | "recommend" | "reminders" | "weekly";
export type AiOperation = QuotaGroup | "evaluate";

export const CONFIGURABLE_GROUPS = ["parse", "recommend", "reminders"] as const;
export type ConfigurableGroup = (typeof CONFIGURABLE_GROUPS)[number];
export const MAX_DAILY_LIMIT = 10_000;

export const GROUP_OPERATIONS: Record<QuotaGroup, AiOperation[]> = {
  parse: ["parse", "evaluate"],
  recommend: ["recommend"],
  reminders: ["reminders"],
  weekly: ["weekly"],
};

const groupOf = (operation: AiOperation): QuotaGroup => (operation === "evaluate" ? "parse" : operation);

export class AiQuota {
  constructor(
    private readonly db: Db,
    private readonly defaultLimits: Record<QuotaGroup, number>,
  ) {}

  async limits(q: Queryable = this.db): Promise<Record<ConfigurableGroup, number>> {
    const saved = await q.query<{ quota_group: ConfigurableGroup; daily_limit: number }>(
      "SELECT quota_group, daily_limit FROM ai_quota_limits",
    );
    const { parse, recommend, reminders } = this.defaultLimits;
    return { parse, recommend, reminders, ...Object.fromEntries(saved.rows.map((r) => [r.quota_group, r.daily_limit])) };
  }

  async consume(userId: string, timezone: string, operation: AiOperation): Promise<string | null> {
    const group = groupOf(operation);
    const result = await withTransaction(this.db, async (tx) => {
      await tx.query("SELECT 1 FROM users WHERE user_id = $1 FOR UPDATE", [userId]);
      return tx.query<{ log_id: string }>(
        `INSERT INTO ai_usage_log (user_id, operation)
         SELECT $1, $2::text
         WHERE (SELECT count(*) FROM ai_usage_log
                WHERE user_id = $1 AND operation = ANY($5::text[])
                  AND created_at >= date_trunc('day', now() AT TIME ZONE $3) AT TIME ZONE $3)
               < COALESCE((SELECT daily_limit FROM ai_quota_limits WHERE quota_group = $6), $4::int)
         RETURNING log_id`,
        [userId, operation, timezone, this.defaultLimits[group], GROUP_OPERATIONS[group], group],
      );
    });
    return result.rows[0]?.log_id ?? null;
  }

  async refund(logId: string): Promise<void> {
    await this.db.query("DELETE FROM ai_usage_log WHERE log_id = $1", [logId]);
  }
}
