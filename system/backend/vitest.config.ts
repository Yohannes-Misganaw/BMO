import { defineConfig } from "vitest/config";
import { baseDatabaseUrl, MAX_WORKERS } from "./tests/databases.js";

export default defineConfig({
  test: {
    maxWorkers: MAX_WORKERS,
    globalSetup: "./tests/global-setup.ts",
    env: {
      NODE_ENV: "test",
      DATABASE_URL: baseDatabaseUrl(),
      JWT_SECRET: "test-secret-that-is-at-least-32-characters",
      AI_SERVICE_TOKEN: "test-ai-token",
      BCRYPT_ROUNDS: "4",
      AI_DAILY_QUOTA: "3",
      AI_DAILY_RECOMMENDATION_QUOTA: "3",
      AI_DAILY_REMINDER_QUOTA: "3",
      REMINDER_TICK_MS: "0",
    },
  },
});
