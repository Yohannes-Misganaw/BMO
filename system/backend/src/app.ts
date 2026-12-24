import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Config } from "./config.js";
import type { Db } from "./db/pool.js";
import { createAuthMiddleware, requireAdmin } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { storeErrorsIn } from "./lib/report-error.js";
import { AiTaskQueue } from "./modules/ai/task-queue.js";
import { syncRoutes } from "./modules/sync/routes.js";
import { SyncService } from "./modules/sync/service.js";
import { adminRoutes } from "./modules/admin/routes.js";
import type { AiClient } from "./modules/ai/client.js";
import { AiQuota } from "./modules/ai/quota.js";
import { aiRoutes } from "./modules/ai/routes.js";
import { authRoutes } from "./modules/auth/routes.js";
import { AuthService } from "./modules/auth/service.js";
import { categoryRoutes } from "./modules/categories/routes.js";
import { preferenceRoutes } from "./modules/dashboard/preferences.js";
import { RecommendationService } from "./modules/dashboard/recommendations.js";
import { dashboardRoutes, recommendationRoutes } from "./modules/dashboard/routes.js";
import { dataRoutes } from "./modules/data/routes.js";
import { DataService } from "./modules/data/service.js";
import { insightRoutes } from "./modules/insights/routes.js";
import { WeeklyReviewService } from "./modules/insights/weekly.js";
import type { Mailer } from "./modules/mail/mailer.js";
import { deviceRoutes, notificationRoutes, reminderRoutes } from "./modules/notifications/routes.js";
import { tagRoutes, taskRoutes } from "./modules/tasks/routes.js";
import { TaskService } from "./modules/tasks/service.js";
import { SubtaskService } from "./modules/tasks/subtasks.js";

export type AppDeps = { config: Config; db: Db; ai: AiClient; mailer: Mailer };

export function createQuota(db: Db, config: Config): AiQuota {
  return new AiQuota(db, {
    parse: config.AI_DAILY_QUOTA,
    recommend: config.AI_DAILY_RECOMMENDATION_QUOTA,
    reminders: config.AI_DAILY_REMINDER_QUOTA,
    weekly: 1,
  });
}

export function createApp({ config, db, ai, mailer }: AppDeps): Express {
  storeErrorsIn(db);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS.split(",").map((o) => o.trim()) }));

  const requireAuth = createAuthMiddleware(db, config.JWT_SECRET);
  const authService = new AuthService(db, config, mailer);
  const taskService = new TaskService(db, ai);
  const quota = createQuota(db, config);
  const recommendations = new RecommendationService(db, ai, quota, taskService);
  const subtaskService = new SubtaskService(db);
  const sync = new SyncService(db, ai, taskService, subtaskService, new AiTaskQueue(db, taskService, quota), authService);
  const weekly = new WeeklyReviewService(db, ai, quota);

  app.get("/health", async (_req, res) => {
    await db.query("SELECT 1");
    res.json({ status: "ok" });
  });

  app.use("/api/data", requireAuth, dataRoutes(new DataService(db, taskService)));
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/auth", authRoutes(authService, requireAuth));
  app.use(
    "/api/admin",
    requireAuth,
    requireAdmin,
    adminRoutes(db, ai, quota, {
      inputPerMillion: config.OPENAI_INPUT_PRICE_PER_MILLION,
      outputPerMillion: config.OPENAI_OUTPUT_PRICE_PER_MILLION,
    }),
  );
  app.use("/api/tasks", requireAuth, taskRoutes(taskService, subtaskService));
  app.use("/api/sync", requireAuth, syncRoutes(sync));
  app.use("/api/tags", requireAuth, tagRoutes(taskService));
  app.use("/api/categories", requireAuth, categoryRoutes(db));
  app.use("/api/ai", requireAuth, aiRoutes(taskService, quota));
  app.use("/api/dashboard", requireAuth, dashboardRoutes(db, taskService, recommendations, weekly));
  app.use("/api/recommendations", requireAuth, recommendationRoutes(recommendations));
  app.use("/api/insights", requireAuth, insightRoutes(db, weekly));
  app.use("/api/preferences", requireAuth, preferenceRoutes(db));
  app.use("/api/notifications", requireAuth, notificationRoutes(db));
  app.use("/api/reminders", requireAuth, reminderRoutes(db));
  app.use("/api/devices", requireAuth, deviceRoutes(db));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
