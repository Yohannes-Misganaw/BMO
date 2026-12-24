import { type Db, withTransaction } from "../../db/pool.js";
import { type AiQuota, CONFIGURABLE_GROUPS, type ConfigurableGroup, GROUP_OPERATIONS } from "../ai/quota.js";
import type { Admin } from "./users.js";

export const NEAR_LIMIT_RATIO = 0.8;
const MAX_LISTED = 100;

export type HeavyUser = {
  userId: string;
  username: string;
  group: ConfigurableGroup;
  used: number;
  limit: number;
  status: "near" | "reached";
};

export class QuotaAdminService {
  constructor(
    private readonly db: Db,
    private readonly quota: AiQuota,
  ) {}

  async overview(): Promise<{ limits: Record<ConfigurableGroup, number>; users: HeavyUser[]; hasUsage: boolean }> {
    const limits = await this.quota.limits();
    const [users, usage] = await Promise.all([
      this.db.query<{ user_id: string; username: string; quota_group: ConfigurableGroup; used: number }>(
        `WITH limits AS (
           SELECT key AS quota_group, value::int AS daily_limit FROM jsonb_each_text($1::jsonb)
         ), operations AS (
           SELECT key AS quota_group, jsonb_array_elements_text(value) AS operation FROM jsonb_each($2::jsonb)
         ), used AS (
           SELECT l.user_id, o.quota_group, count(*)::int AS used
           FROM ai_usage_log l
           JOIN operations o ON o.operation = l.operation
           JOIN users u ON u.user_id = l.user_id
           WHERE l.created_at > now() - interval '2 days'
             AND l.created_at >= date_trunc('day', now() AT TIME ZONE u.timezone) AT TIME ZONE u.timezone
           GROUP BY l.user_id, o.quota_group
         )
         SELECT u.user_id, u.username, used.quota_group, used.used
         FROM used JOIN limits USING (quota_group) JOIN users u ON u.user_id = used.user_id
         WHERE used.used >= limits.daily_limit * $3::numeric
         ORDER BY used.used::numeric / GREATEST(limits.daily_limit, 1) DESC, u.username
         LIMIT $4`,
        [JSON.stringify(limits), JSON.stringify(GROUP_OPERATIONS), NEAR_LIMIT_RATIO, MAX_LISTED],
      ),
      this.db.query("SELECT 1 FROM ai_usage_log LIMIT 1"),
    ]);
    return {
      limits,
      users: users.rows.map((r) => ({
        userId: r.user_id,
        username: r.username,
        group: r.quota_group,
        used: r.used,
        limit: limits[r.quota_group],
        status: r.used >= limits[r.quota_group] ? "reached" : "near",
      })),
      hasUsage: Boolean(usage.rowCount),
    };
  }

  async update(admin: Admin, changes: Partial<Record<ConfigurableGroup, number>>): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      await tx.query("LOCK TABLE ai_quota_limits IN SHARE ROW EXCLUSIVE MODE");
      const before = await this.quota.limits(tx);
      const changed = CONFIGURABLE_GROUPS.filter((g) => changes[g] !== undefined && changes[g] !== before[g]);
      if (!changed.length) return;
      for (const group of changed) {
        await tx.query(
          `INSERT INTO ai_quota_limits (quota_group, daily_limit) VALUES ($1, $2)
           ON CONFLICT (quota_group) DO UPDATE SET daily_limit = EXCLUDED.daily_limit, updated_at = now()`,
          [group, changes[group]],
        );
      }
      const details = Object.fromEntries(changed.map((g) => [g, { from: before[g], to: changes[g] }]));
      await tx.query(
        "INSERT INTO admin_actions (admin_id, admin_username, action, details) VALUES ($1, $2, 'update_quotas', $3)",
        [admin.id, admin.username, JSON.stringify(details)],
      );
    });
  }
}
