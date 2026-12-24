import { createApp, createQuota } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrator.js";
import { createPool } from "./db/pool.js";
import { startJob } from "./lib/jobs.js";
import { HttpAiClient } from "./modules/ai/client.js";
import { purgeExpiredAccounts } from "./modules/account/maintenance.js";
import { WeeklyReviewService } from "./modules/insights/weekly.js";
import { createMailer } from "./modules/mail/mailer.js";
import { UnconfiguredPushSender } from "./modules/notifications/push.js";
import { ReminderScheduler } from "./modules/notifications/scheduler.js";
import { rescoreStaleTasks } from "./modules/tasks/rescore.js";

const MINUTE_MS = 60_000;

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await runMigrations(db);

const ai = new HttpAiClient(config.AI_SERVICE_URL, config.AI_SERVICE_TOKEN, config.AI_SERVICE_TIMEOUT_MS);
const server = createApp({ config, db, ai, mailer: createMailer(config) }).listen(config.PORT, () => {
  console.log(`TaPS backend listening on :${config.PORT}`);
});

const quota = createQuota(db, config);
const scheduler = new ReminderScheduler(db, ai, quota, new UnconfiguredPushSender(), {
  push: { attempts: 3, baseDelayMs: 1000 },
  batchSize: 50,
});
const stopScheduler = config.REMINDER_TICK_MS > 0 ? scheduler.start(config.REMINDER_TICK_MS) : async () => {};

const weekly = new WeeklyReviewService(db, ai, quota);
const stopJobs = [
  startJob("Account maintenance", 60 * MINUTE_MS, () => purgeExpiredAccounts(db)),
  startJob("Weekly reviews", MINUTE_MS, () => weekly.generateDue(50)),
  startJob("Priority refresh", 5 * MINUTE_MS, () => rescoreStaleTasks(db, ai)),
];

const shutdown = () => {
  server.close(async () => {
    await stopScheduler();
    await Promise.all(stopJobs.map((stop) => stop()));
    await db.end();
    process.exit(0);
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
