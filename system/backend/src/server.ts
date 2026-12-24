import { createApp, createQuota } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrator.js";
import { createPool } from "./db/pool.js";
import { HttpAiClient } from "./modules/ai/client.js";
import { startMaintenance } from "./modules/account/maintenance.js";
import { createMailer } from "./modules/mail/mailer.js";
import { UnconfiguredPushSender } from "./modules/notifications/push.js";
import { ReminderScheduler } from "./modules/notifications/scheduler.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await runMigrations(db);

const ai = new HttpAiClient(config.AI_SERVICE_URL, config.AI_SERVICE_TOKEN, config.AI_SERVICE_TIMEOUT_MS);
const server = createApp({ config, db, ai, mailer: createMailer(config) }).listen(config.PORT, () => {
  console.log(`TaPS backend listening on :${config.PORT}`);
});

const scheduler = new ReminderScheduler(db, ai, createQuota(db, config), new UnconfiguredPushSender(), {
  push: { attempts: 3, baseDelayMs: 1000 },
  batchSize: 50,
});
const stopScheduler = config.REMINDER_TICK_MS > 0 ? scheduler.start(config.REMINDER_TICK_MS) : async () => {};

const stopMaintenance = startMaintenance(db, 60 * 60_000);

const shutdown = () => {
  server.close(async () => {
    await stopScheduler();
    await stopMaintenance();
    await db.end();
    process.exit(0);
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
