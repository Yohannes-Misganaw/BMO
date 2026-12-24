import type { Db } from "../../db/pool.js";
import { ERROR_RETENTION_DAYS } from "../../lib/report-error.js";

export async function purgeExpiredAccounts(db: Db): Promise<number> {
  const removed = await db.query("DELETE FROM users WHERE deletion_scheduled_at <= now()");
  await db.query("DELETE FROM password_reset_tokens WHERE expires_at <= now() - interval '1 day'");
  await db.query("DELETE FROM sessions WHERE expires_at <= now()");
  await db.query("DELETE FROM error_logs WHERE last_at < now() - make_interval(days => $1)", [ERROR_RETENTION_DAYS]);
  await db.query("DELETE FROM sync_operations WHERE created_at < now() - interval '60 days'");
  return removed.rowCount ?? 0;
}
