import type { Db } from "../../db/pool.js";

export async function purgeExpiredAccounts(db: Db): Promise<number> {
  const removed = await db.query("DELETE FROM users WHERE deletion_scheduled_at <= now()");
  await db.query("DELETE FROM password_reset_tokens WHERE expires_at <= now() - interval '1 day'");
  await db.query("DELETE FROM sessions WHERE expires_at <= now()");
  return removed.rowCount ?? 0;
}

export function startMaintenance(db: Db, intervalMs: number): () => Promise<void> {
  let current: Promise<unknown> = Promise.resolve();
  const run = () => {
    current = purgeExpiredAccounts(db).catch((error) => console.error("Account maintenance failed", error));
  };
  run();
  const handle = setInterval(run, intervalMs);
  return async () => {
    clearInterval(handle);
    await current;
  };
}
