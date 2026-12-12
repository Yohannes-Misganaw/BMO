import { loadConfig } from "../config.js";
import { runMigrations } from "./migrator.js";
import { createPool } from "./pool.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);

try {
  const applied = await runMigrations(db);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date");
} finally {
  await db.end();
}
