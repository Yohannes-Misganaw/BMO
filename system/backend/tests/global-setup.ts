import { runMigrations } from "../src/db/migrator.js";
import { createPool } from "../src/db/pool.js";
import { baseDatabaseUrl, MAX_WORKERS, workerDatabaseUrl } from "./databases.js";

export default async function setup(): Promise<void> {
  const admin = createPool(baseDatabaseUrl());
  try {
    for (let worker = 1; worker <= MAX_WORKERS; worker += 1) {
      const url = workerDatabaseUrl(baseDatabaseUrl(), String(worker));
      const name = new URL(url).pathname.slice(1);
      const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
      if (!existing.rowCount) await admin.query(`CREATE DATABASE "${name}"`);
      const db = createPool(url);
      await runMigrations(db).finally(() => db.end());
    }
  } finally {
    await admin.end();
  }
}
