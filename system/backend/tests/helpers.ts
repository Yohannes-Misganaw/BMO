import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { runMigrations } from "../src/db/migrator.js";
import { createPool, type Db } from "../src/db/pool.js";
import { workerDatabaseUrl } from "./databases.js";
import {
  type AiClient,
  AiUnavailableError,
  type EvaluateRequest,
  type Evaluation,
  type ParsedTask,
  type PriorityBatchRequest,
  type Recommendation,
  type RecommendRequest,
  type ReminderPlan,
  type ReminderPlanRequest,
  type WeeklyAdvice,
  type WeeklyReviewRequest,
} from "../src/modules/ai/client.js";
import type { Mail, Mailer } from "../src/modules/mail/mailer.js";

export class FakeAiClient implements AiClient {
  available = true;
  parsed: ParsedTask = {
    title: "Submit data structures assignment",
    description: null,
    dueAt: "2030-01-04T14:00:00.000Z",
    estimatedMinutes: 180,
    category: "Academic",
    importance: 4,
    tags: ["dsa"],
    source: "rules",
  };
  priorityCalls = 0;
  recommendMode: "reverse" | "down" | "unknown-id" = "reverse";
  recommendCalls = 0;
  reminderMode: "one-hour-before" | "down" = "one-hour-before";
  reminderCalls: ReminderPlanRequest[] = [];
  evaluateCalls: EvaluateRequest[] = [];
  batchCalls: PriorityBatchRequest[] = [];
  weeklyCalls: WeeklyReviewRequest[] = [];
  duringReminderPlan: (() => Promise<void>) | null = null;

  async parse(): Promise<ParsedTask> {
    if (!this.available) throw new AiUnavailableError("down");
    return this.parsed;
  }

  async scorePriority(): Promise<number> {
    this.priorityCalls += 1;
    if (!this.available) throw new AiUnavailableError("down");
    return 77;
  }

  async recommend(input: RecommendRequest): Promise<Recommendation> {
    this.recommendCalls += 1;
    if (!this.available || this.recommendMode === "down") throw new AiUnavailableError("down");
    const items = [...input.tasks].reverse().map((t) => ({ id: t.id, rationale: `Because ${t.title}.` }));
    if (this.recommendMode === "unknown-id") items[0] = { id: "not-a-task", rationale: "?" };
    return { items, source: "openai" };
  }

  async evaluate(input: EvaluateRequest): Promise<Evaluation> {
    this.evaluateCalls.push(input);
    if (!this.available) throw new AiUnavailableError("down");
    return { category: "Academic", importance: 5, source: "openai" };
  }

  async scorePriorities(input: PriorityBatchRequest): Promise<Map<string, number>> {
    this.batchCalls.push(input);
    if (!this.available) throw new AiUnavailableError("down");
    return new Map(input.items.map((item) => [item.id, 91]));
  }

  async weeklyReview(input: WeeklyReviewRequest): Promise<WeeklyAdvice> {
    this.weeklyCalls.push(input);
    if (!this.available) throw new AiUnavailableError("down");
    return { summary: "A steady week.", suggestions: ["Start early."], source: "openai" };
  }

  async health(): Promise<{ llm: boolean } | null> {
    return this.available ? { llm: true } : null;
  }

  async planReminders(input: ReminderPlanRequest): Promise<ReminderPlan> {
    this.reminderCalls.push(input);
    if (!this.available || this.reminderMode === "down") throw new AiUnavailableError("down");
    if (this.duringReminderPlan) await this.duringReminderPlan();
    const due = new Date(input.task.dueAt).getTime();
    const at = Math.max(due - 3_600_000, new Date(input.now).getTime() + 60_000);
    return {
      reminders: at < due ? [{ at: new Date(at).toISOString(), guidance: `Start on ${input.task.title}.` }] : [],
      source: "openai",
    };
  }
}

export class FakeMailer implements Mailer {
  sent: Mail[] = [];

  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }
}

export type TestContext = { app: Express; db: Db; ai: FakeAiClient; mailer: FakeMailer };

export async function setup(): Promise<TestContext> {
  const config = loadConfig();
  const db = createPool(workerDatabaseUrl(config.DATABASE_URL, process.env.VITEST_POOL_ID ?? "1"));
  await runMigrations(db);
  const ai = new FakeAiClient();
  const mailer = new FakeMailer();
  return { app: createApp({ config, db, ai, mailer }), db, ai, mailer };
}

export async function resetDb(db: Db): Promise<void> {
  await db.query("DELETE FROM users");
  await db.query("DELETE FROM admin_actions");
  await db.query("DELETE FROM ai_quota_limits");
  await db.query("DELETE FROM error_logs");
  await db.query("DELETE FROM ai_provider_calls");
  await db.query("DELETE FROM service_heartbeats");
}

let counter = 0;

export async function registerUser(app: Express, overrides: Record<string, unknown> = {}) {
  counter += 1;
  const body = {
    email: `user${counter}@example.com`,
    username: `user${counter}`,
    password: "secret123",
    ...overrides,
  };
  const res = await request(app).post("/api/auth/register").send(body).expect(201);
  return {
    ...body,
    accessToken: res.body.accessToken as string,
    refreshToken: res.body.refreshToken as string,
    userId: res.body.user.id as string,
  };
}
