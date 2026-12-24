import { runMigrations } from "../src/db/migrator.js";
import { createPool, type Db } from "../src/db/pool.js";
import { baseDatabaseUrl, MAX_WORKERS, workerDatabaseUrl } from "./databases.js";

async function recreate(admin: Db, worker: number): Promise<void> {
  const url = workerDatabaseUrl(baseDatabaseUrl(), String(worker));
  const name = new URL(url).pathname.slice(1);
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  const db = createPool(url);
  await runMigrations(db).finally(() => db.end());
}

export default async function setup(): Promise<void> {
  const admin = createPool(baseDatabaseUrl());
  try {
    await Promise.all(Array.from({ length: MAX_WORKERS }, (_, index) => recreate(admin, index + 1)));
  } finally {
    await admin.end();
  }
}
