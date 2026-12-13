import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        "postgres://taps:taps_dev_password@127.0.0.1:55432/taps_test",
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
