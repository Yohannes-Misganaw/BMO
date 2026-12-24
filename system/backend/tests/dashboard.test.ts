import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AiQuota } from "../src/modules/ai/quota.js";
import { NOTICES } from "../src/modules/dashboard/recommendations.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;
let userId: string;

const auth = () => ({ authorization: `Bearer ${token}` });
const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

type Item = { task: { id: string; title: string; isCompleted: boolean }; rationale: string | null };

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  ctx.ai.available = true;
  ctx.ai.recommendMode = "reverse";
  ctx.ai.recommendCalls = 0;
  const user = await registerUser(ctx.app);
  token = user.accessToken;
  userId = user.userId;
});
afterAll(async () => {
  await ctx.db.end();
});

async function createTask(body: Record<string, unknown>) {
  return (await request(ctx.app).post("/api/tasks").set(auth()).send(body).expect(201)).body.task;
}

const generate = async () =>
  (await request(ctx.app).post("/api/recommendations/daily").set(auth()).expect(201)).body.recommendation;
const titles = (rec: { items: Item[] }) => rec.items.map((i) => i.task.title);
const setBudget = (minutes: number) =>
  request(ctx.app).patch("/api/preferences").set(auth()).send({ dailyFocusMinutes: minutes }).expect(200);

describe("dashboard", () => {
  it("summarizes pending, completed-today, overdue and upcoming tasks", async () => {
    await createTask({ title: "Late essay", dueAt: inHours(-5) });
    await createTask({ title: "Lab", dueAt: inHours(72) });
    await createTask({ title: "Far away", dueAt: inHours(10 * 24) });
    await createTask({ title: "Someday" });
    const done = await createTask({ title: "Done thing" });
    await request(ctx.app).patch(`/api/tasks/${done.id}`).set(auth()).send({ isCompleted: true }).expect(200);

    const res = await request(ctx.app).get("/api/dashboard").set(auth()).expect(200);
    expect(res.body.counts).toEqual({ pending: 4, completedToday: 1, overdue: 1, upcoming: 1, total: 5 });
    expect(res.body.upcoming.map((t: { title: string }) => t.title)).toEqual(["Lab"]);
    expect(res.body.recommendation).toBeNull();
    expect(res.body.recommendationDue).toBe(true);
  });

  it("is empty for a new user", async () => {
    const res = await request(ctx.app).get("/api/dashboard").set(auth()).expect(200);
    expect(res.body.counts.total).toBe(0);
    expect(res.body.upcoming).toEqual([]);
  });
});

describe("daily recommendation", () => {
  it("picks tasks due within seven days, uses the AI order and rationales, and stores the result", async () => {
    await createTask({ title: "High", dueAt: inHours(24), priorityScore: 90 });
    await createTask({ title: "Overdue", dueAt: inHours(-24), priorityScore: 60 });
    await createTask({ title: "Next month", dueAt: inHours(30 * 24), priorityScore: 99 });
    await createTask({ title: "Undated", priorityScore: 99 });

    const rec = await generate();
    expect(titles(rec)).toEqual(["Overdue", "High"]);
    expect(rec.items.map((i: Item) => i.rationale)).toEqual(["Because Overdue.", "Because High."]);
    expect(rec.source).toBe("openai");
    expect(rec.notice).toBeNull();

    const dash = await request(ctx.app).get("/api/dashboard").set(auth()).expect(200);
    expect(dash.body.recommendation.id).toBe(rec.id);
    expect(dash.body.recommendationDue).toBe(false);
  });

  it("fits the daily time budget but always includes the top task", async () => {
    await setBudget(60);
    await createTask({ title: "A 45m", dueAt: inHours(24), estimatedMinutes: 45, priorityScore: 90 });
    await createTask({ title: "B 30m", dueAt: inHours(24), estimatedMinutes: 30, priorityScore: 80 });
    await createTask({ title: "C 15m", dueAt: inHours(24), estimatedMinutes: 15, priorityScore: 70 });
    ctx.ai.recommendMode = "down";
    const rec = await generate();
    expect(titles(rec)).toEqual(["A 45m", "C 15m"]);
    expect(rec.plannedMinutes).toBe(60);
    expect(rec.overBudget).toBe(false);

    await setBudget(15);
    await createTask({ title: "Huge", dueAt: inHours(24), estimatedMinutes: 600, priorityScore: 100 });
    const big = await generate();
    expect(titles(big)).toEqual(["Huge"]);
    expect(big.overBudget).toBe(true);
  });

  it("caps the list at five tasks", async () => {
    for (let i = 0; i < 8; i += 1) await createTask({ title: `T${i}`, dueAt: inHours(24), estimatedMinutes: 10 });
    expect((await generate()).items).toHaveLength(5);
  });

  it("keeps looking past large tasks for one that fits the budget", async () => {
    await setBudget(330);
    for (let i = 0; i < 21; i += 1) {
      await createTask({ title: `Big ${i}`, dueAt: inHours(24), estimatedMinutes: 300, priorityScore: 90 - i });
    }
    await createTask({ title: "Small", dueAt: inHours(24), estimatedMinutes: 20, priorityScore: 10 });
    expect(titles(await generate())).toEqual(["Small", "Big 0"]);
  });

  it("falls back to priority order without rationales and refunds the quota when the AI is down", async () => {
    await createTask({ title: "First", dueAt: inHours(24), priorityScore: 90 });
    await createTask({ title: "Second", dueAt: inHours(24), priorityScore: 50 });
    ctx.ai.recommendMode = "down";
    const rec = await generate();
    expect(titles(rec)).toEqual(["First", "Second"]);
    expect(rec.items.every((i: Item) => i.rationale === null)).toBe(true);
    expect(rec.source).toBe("fallback");
    expect(rec.notice).toBe(NOTICES.unavailable);
    const used = await ctx.db.query("SELECT count(*)::int AS n FROM ai_usage_log WHERE user_id = $1", [userId]);
    expect(used.rows[0].n).toBe(0);
  });

  it("falls back when the AI returns tasks it was not given", async () => {
    await createTask({ title: "Only", dueAt: inHours(24) });
    await createTask({ title: "Other", dueAt: inHours(24) });
    ctx.ai.recommendMode = "unknown-id";
    const rec = await generate();
    expect(rec.source).toBe("fallback");
    expect(rec.items).toHaveLength(2);
    const used = await ctx.db.query("SELECT count(*)::int AS n FROM ai_usage_log WHERE user_id = $1", [userId]);
    expect(used.rows[0].n).toBe(0);
  });

  it("falls back without calling the AI once the daily quota is used", async () => {
    await createTask({ title: "Task", dueAt: inHours(24) });
    for (let i = 0; i < 3; i += 1) await generate();
    expect(ctx.ai.recommendCalls).toBe(3);
    const rec = await generate();
    expect(ctx.ai.recommendCalls).toBe(3);
    expect(rec.source).toBe("fallback");
    expect(rec.notice).toBe(NOTICES.quota);
  });

  it("does not exceed the quota under concurrent requests", async () => {
    const quota = new AiQuota(ctx.db, { parse: 3, recommend: 3, weekly: 1, reminders: 3 });
    await Promise.all(Array.from({ length: 10 }, () => ctx.db.query("SELECT pg_sleep(0.05)")));
    const results = await Promise.all(Array.from({ length: 20 }, () => quota.consume(userId, "UTC", "recommend")));
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it("keeps daily plans and natural-language entry on separate quotas", async () => {
    await createTask({ title: "Task", dueAt: inHours(24) });
    for (let i = 0; i < 3; i += 1) await generate();
    await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "call mum tomorrow" }).expect(200);
  });

  it("explains an empty plan when nothing is due this week", async () => {
    await createTask({ title: "Someday" });
    const rec = await generate();
    expect(rec.items).toEqual([]);
    expect(rec.notice).toBe(NOTICES.empty);
    expect(ctx.ai.recommendCalls).toBe(0);
  });

  it("is due again when an empty plan is overtaken by a task due this week", async () => {
    const due = async () => (await request(ctx.app).get("/api/recommendations/daily").set(auth()).expect(200)).body.due;
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ dailyRecommendationTime: "00:00" }).expect(200);
    await generate();
    await createTask({ title: "Someday" });
    await createTask({ title: "Next month", dueAt: inHours(30 * 24) });
    expect(await due()).toBe(false);
    await createTask({ title: "Lab", dueAt: inHours(24) });
    expect(await due()).toBe(true);
    await generate();
    await createTask({ title: "Essay", dueAt: inHours(24) });
    expect(await due()).toBe(false);
  });

  it("shows current task state and drops deleted tasks", async () => {
    const keep = await createTask({ title: "Keep", dueAt: inHours(24) });
    const gone = await createTask({ title: "Gone", dueAt: inHours(24) });
    await generate();
    await request(ctx.app).patch(`/api/tasks/${keep.id}`).set(auth()).send({ isCompleted: true }).expect(200);
    await request(ctx.app).delete(`/api/tasks/${gone.id}`).set(auth()).expect(204);
    const latest = (await request(ctx.app).get("/api/recommendations/daily").set(auth()).expect(200)).body;
    expect(latest.recommendation.items.map((i: Item) => [i.task.title, i.task.isCompleted])).toEqual([["Keep", true]]);
  });

  it("is due again once the configured daily time has passed since the last one", async () => {
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ dailyRecommendationTime: "00:00" }).expect(200);
    const rec = await generate();
    expect((await request(ctx.app).get("/api/recommendations/daily").set(auth())).body.due).toBe(false);
    await ctx.db.query("UPDATE recommendations SET generated_at = now() - interval '1 day' WHERE recommendation_id = $1", [
      rec.id,
    ]);
    expect((await request(ctx.app).get("/api/recommendations/daily").set(auth())).body.due).toBe(true);
  });

  it("keeps recommendations private to each user", async () => {
    await createTask({ title: "Mine", dueAt: inHours(24) });
    await generate();
    const other = await registerUser(ctx.app);
    const res = await request(ctx.app)
      .get("/api/recommendations/daily")
      .set("authorization", `Bearer ${other.accessToken}`)
      .expect(200);
    expect(res.body.recommendation).toBeNull();
  });
});

describe("preferences", () => {
  it("returns defaults and validates updates", async () => {
    const res = await request(ctx.app).get("/api/preferences").set(auth()).expect(200);
    expect(res.body.preferences).toMatchObject({ dailyRecommendationTime: "07:00", dailyFocusMinutes: 240 });
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ dailyRecommendationTime: "25:00" }).expect(400);
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ dailyFocusMinutes: 5 }).expect(400);
    const updated = await request(ctx.app)
      .patch("/api/preferences")
      .set(auth())
      .send({ dailyRecommendationTime: "06:30" })
      .expect(200);
    expect(updated.body.preferences).toMatchObject({ dailyRecommendationTime: "06:30", dailyFocusMinutes: 240 });
  });
});
