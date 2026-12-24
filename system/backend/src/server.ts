import { createApp, createQuota } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrator.js";
import { createPool } from "./db/pool.js";
import { startJob } from "./lib/jobs.js";
import { recordHeartbeat } from "./modules/admin/health.js";
import { HttpAiClient } from "./modules/ai/client.js";
import { AiTaskQueue } from "./modules/ai/task-queue.js";
import { recordProviderCall } from "./modules/ai/usage.js";
import { purgeExpiredAccounts } from "./modules/account/maintenance.js";
import { WeeklyReviewService } from "./modules/insights/weekly.js";
import { createMailer } from "./modules/mail/mailer.js";
import { UnconfiguredPushSender } from "./modules/notifications/push.js";
import { ReminderScheduler } from "./modules/notifications/scheduler.js";
import { rescoreStaleTasks } from "./modules/tasks/rescore.js";
import { TaskService } from "./modules/tasks/service.js";

const MINUTE_MS = 60_000;
const PROXY_KEEPS_CONNECTIONS_MS = 2 * MINUTE_MS;

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await runMigrations(db);

const ai = new HttpAiClient(config.AI_SERVICE_URL, config.AI_SERVICE_TOKEN, config.AI_SERVICE_TIMEOUT_MS, (usage) =>
  recordProviderCall(db, usage),
);
const server = createApp({ config, db, ai, mailer: createMailer(config) }).listen(config.PORT, () => {
  console.log(`TaPS backend listening on :${config.PORT}`);
});

server.keepAliveTimeout = PROXY_KEEPS_CONNECTIONS_MS + MINUTE_MS;

function startBackgroundJobs() {
  const quota = createQuota(db, config);
  const scheduler = new ReminderScheduler(db, ai, quota, new UnconfiguredPushSender(), {
    push: { attempts: 3, baseDelayMs: 1000 },
    batchSize: 50,
  });

  const aiQueue = new AiTaskQueue(db, new TaskService(db, ai), quota);
  const weekly = new WeeklyReviewService(db, ai, quota);
  return [
    ...(config.REMINDER_TICK_MS > 0 ? [scheduler.start(config.REMINDER_TICK_MS)] : []),
    startJob("Heartbeat", MINUTE_MS / 2, () => recordHeartbeat(db)),
    startJob("Account maintenance", 60 * MINUTE_MS, () => purgeExpiredAccounts(db)),
    startJob("Weekly reviews", MINUTE_MS, () => weekly.generateDue(50)),
    startJob("Queued AI requests", 5000, async (signal) => {
      if ((await aiQueue.run(20, signal)) && !signal.aborted) await rescoreStaleTasks(db, ai);
    }),
    startJob("Priority refresh", 5 * MINUTE_MS, () => rescoreStaleTasks(db, ai)),
  ];
}

const stopJobs = config.BACKGROUND_JOBS === "on" ? startBackgroundJobs() : [];

const shutdown = () => {
  server.close(async () => {
    await Promise.all(stopJobs.map((stop) => stop()));
    await db.end();
    process.exit(0);
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
