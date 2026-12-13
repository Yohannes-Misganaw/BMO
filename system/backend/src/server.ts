import { createApp, createQuota } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrator.js";
import { createPool } from "./db/pool.js";
import { HttpAiClient } from "./modules/ai/client.js";
import { UnconfiguredPushSender } from "./modules/notifications/push.js";
import { ReminderScheduler } from "./modules/notifications/scheduler.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await runMigrations(db);

const ai = new HttpAiClient(config.AI_SERVICE_URL, config.AI_SERVICE_TOKEN, config.AI_SERVICE_TIMEOUT_MS);
const server = createApp({ config, db, ai }).listen(config.PORT, () => {
  console.log(`TaPS backend listening on :${config.PORT}`);
});

const scheduler = new ReminderScheduler(db, ai, createQuota(db, config), new UnconfiguredPushSender(), {
  push: { attempts: 3, baseDelayMs: 1000 },
  batchSize: 50,
});
const stopScheduler = config.REMINDER_TICK_MS > 0 ? scheduler.start(config.REMINDER_TICK_MS) : async () => {};

const shutdown = () => {
  server.close(() => void stopScheduler().then(() => db.end()).then(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
