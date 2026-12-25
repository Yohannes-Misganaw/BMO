import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(24 * 60 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  AI_SERVICE_URL: z.string().url().default("http://127.0.0.1:8100"),
  AI_SERVICE_TOKEN: z.string().min(1),
  AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  AI_DAILY_QUOTA: z.coerce.number().int().nonnegative().default(100),
  AI_DAILY_RECOMMENDATION_QUOTA: z.coerce.number().int().nonnegative().default(10),
  AI_DAILY_REMINDER_QUOTA: z.coerce.number().int().nonnegative().default(50),
  OPENAI_INPUT_PRICE_PER_MILLION: z.coerce.number().nonnegative().default(0.15),
  OPENAI_OUTPUT_PRICE_PER_MILLION: z.coerce.number().nonnegative().default(0.6),
  BACKGROUND_JOBS: z.enum(["on", "off"]).default("on"),
  REMINDER_TICK_MS: z.coerce.number().int().nonnegative().default(30_000),
  WEB_URL: z.string().url().default("http://localhost:3000"),
  SMTP_URL: z.string().optional().transform((value) => value || undefined),
  MAIL_FROM: z.string().default("TaPS <no-reply@taps.local>"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
