import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQuota } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { WEEKLY_NOTICES, WeeklyReviewService } from "../src/modules/insights/weekly.js";
import { rescoreStaleTasks } from "../src/modules/tasks/rescore.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

let ctx: TestContext;
let token: string;
let userId: string;
let weekly: WeeklyReviewService;
const auth = () => ({ authorization: `Bearer ${token}` });
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const get = (path: string) => request(ctx.app).get(path).set(auth()).expect(200);
const patch = (id: string, body: object) => request(ctx.app).patch(`/api/tasks/${id}`).set(auth()).send(body);

async function addTask(body: object): Promise<{ id: string; categoryId: string; priorityScore: number }> {
  const res = await request(ctx.app).post("/api/tasks").set(auth()).send(body).expect(201);
  return res.body.task;
}

async function complete(id: string, completedAt: string, createdAt?: string) {
  await ctx.db.query(
    `UPDATE tasks SET is_completed = true, completed_at = $2, created_at = COALESCE($3::timestamptz, created_at)
     WHERE task_id = $1`,
    [id, completedAt, createdAt ?? null],
  );
}

beforeAll(async () => {
  ctx = await setup();
  weekly = new WeeklyReviewService(ctx.db, ctx.ai, createQuota(ctx.db, loadConfig()));
});
beforeEach(async () => {
  await resetDb(ctx.db);
  Object.assign(ctx.ai, { available: true, weeklyCalls: [], batchCalls: [], evaluateCalls: [] });
  const user = await registerUser(ctx.app, { timezone: "Africa/Addis_Ababa" });
  token = user.accessToken;
  userId = user.userId;
});
afterAll(async () => {
  await ctx.db.end();
});

describe("deferrals", () => {
  const deferrals = async () => (await ctx.db.query("SELECT 1 FROM task_deferrals")).rowCount;

  it("records moving an open task later, but not earlier, first-time or finished changes", async () => {
    const task = await addTask({ title: "Essay" });
    await patch(task.id, { dueAt: at(DAY_MS) }).expect(200);
    await patch(task.id, { dueAt: at(HOUR_MS) }).expect(200);
    await patch(task.id, { title: "Essay 2" }).expect(200);
    expect(await deferrals()).toBe(0);
    await patch(task.id, { dueAt: at(2 * DAY_MS) }).expect(200);
    expect(await deferrals()).toBe(1);
    await patch(task.id, { isCompleted: true }).expect(200);
    await patch(task.id, { dueAt: at(5 * DAY_MS) }).expect(200);
    await patch(task.id, { isCompleted: false, dueAt: at(6 * DAY_MS) }).expect(200);
    expect(await deferrals()).toBe(1);
  });
});

describe("weekly review", () => {
  const joined = (days: number) =>
    ctx.db.query("UPDATE users SET created_at = now() - make_interval(days => $1)", [days]);

  it("summarizes the past seven days and shows up on the dashboard until read", async () => {
    await joined(20);
    const done = await addTask({ title: "Done" });
    const old = await addTask({ title: "Done long ago" });
    await complete(done.id, at(-DAY_MS));
    await complete(old.id, at(-8 * DAY_MS));
    const moved = await addTask({ title: "Moved", dueAt: at(DAY_MS) });
    await patch(moved.id, { dueAt: at(3 * DAY_MS) }).expect(200);
    await patch(moved.id, { dueAt: at(4 * DAY_MS) }).expect(200);
    await addTask({ title: "Late", dueAt: at(-DAY_MS) });

    expect(await weekly.generateDue(10)).toBe(1);
    expect(ctx.ai.weeklyCalls[0]).toMatchObject({
      counts: { completed: 1, deferred: 1, overdue: 1 },
      completed: ["Done"],
      deferred: ["Moved"],
    });
    expect(ctx.ai.weeklyCalls[0]!.upcoming.map((t) => t.title)).toEqual(["Moved"]);

    const review = (await get("/api/dashboard")).body.weeklyReview;
    expect(review).toMatchObject({ summary: "A steady week.", suggestions: ["Start early."], readAt: null, notice: null });
    await request(ctx.app).post(`/api/insights/weekly-review/${review.id}/read`).set(auth()).expect(204);
    expect((await get("/api/insights/weekly-review")).body.review.readAt).toBeTruthy();
  });

  it("runs once per weekly slot, and not for accounts newer than the slot", async () => {
    expect(await weekly.generateDue(10)).toBe(0);
    await joined(20);
    expect(await weekly.generateDue(10)).toBe(1);
    expect(await weekly.generateDue(10)).toBe(0);
    await ctx.db.query("UPDATE recommendations SET generated_at = now() - interval '7 days 1 minute'");
    expect(await weekly.generateDue(10)).toBe(1);
  });

  it("follows the day and time in the preferences, in the user's time zone", async () => {
    await joined(20);
    const slots = await ctx.db.query<{ day: number; time: string }>(
      `SELECT extract(dow FROM at)::int AS day, to_char(at, 'HH24:MI') AS time
       FROM (SELECT now() AT TIME ZONE 'Africa/Addis_Ababa' + make_interval(mins => m) AS at
             FROM unnest(ARRAY[-1, 2]) WITH ORDINALITY AS x(m, n) ORDER BY n) s`,
    );
    const [earlier, later] = slots.rows as [{ day: number; time: string }, { day: number; time: string }];
    await ctx.db.query(
      `INSERT INTO recommendations (user_id, type, content, generated_at) VALUES ($1, 'weekly', '{}', now() - interval '2 days')`,
      [userId],
    );
    const setTime = ({ day, time }: { day: number; time: string }) =>
      request(ctx.app)
        .patch("/api/preferences")
        .set(auth())
        .send({ weeklyReviewDay: day, weeklyReviewTime: time })
        .expect(200);
    await setTime(later);
    expect(await weekly.generateDue(10)).toBe(0);
    await setTime(earlier);
    expect(await weekly.generateDue(10)).toBe(1);

    await ctx.db.query("UPDATE recommendations SET generated_at = generated_at - interval '1 hour'");
    expect(await weekly.generateDue(10)).toBe(0);
  });

  it("is generated once when two backends look for due reviews together", async () => {
    await joined(20);
    const counts = await Promise.all([weekly.generateDue(10), weekly.generateDue(10), weekly.generateDue(10)]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
    expect((await ctx.db.query("SELECT 1 FROM recommendations WHERE type = 'weekly'")).rowCount).toBe(1);
  });

  it("keeps the numbers when the AI service is down", async () => {
    await joined(20);
    await addTask({ title: "Late", dueAt: at(-DAY_MS) });
    ctx.ai.available = false;
    await weekly.generateDue(10);
    const { review } = (await get("/api/insights/weekly-review")).body;
    expect(review).toMatchObject({
      counts: { overdue: 1 },
      suggestions: [],
      source: "fallback",
      notice: WEEKLY_NOTICES.unavailable,
    });
    expect((await ctx.db.query("SELECT 1 FROM ai_usage_log")).rowCount).toBe(0);
  });

  it("says so when nothing happened, without calling the AI service", async () => {
    await joined(20);
    await weekly.generateDue(10);
    const { review } = (await get("/api/insights/weekly-review")).body;
    expect(review.notice).toBe(WEEKLY_NOTICES.empty);
    expect(review.readAt).toBeTruthy();
    expect(ctx.ai.weeklyCalls).toHaveLength(0);
  });

  it("does not mark another user's review as read", async () => {
    await joined(20);
    await addTask({ title: "Late", dueAt: at(-DAY_MS) });
    await weekly.generateDue(10);
    const { review } = (await get("/api/insights/weekly-review")).body;
    const other = await registerUser(ctx.app);
    await request(ctx.app)
      .post(`/api/insights/weekly-review/${review.id}/read`)
      .set({ authorization: `Bearer ${other.accessToken}` })
      .expect(404);
  });
});

describe("statistics", () => {
  it("counts completions, deferrals, category rates and lead time for each period", async () => {
    const work = (await get("/api/categories")).body.categories.find((c: { name: string }) => c.name === "Work").id;
    const recent = await addTask({ title: "Recent", categoryId: work });
    await complete(recent.id, at(-HOUR_MS / 60), at(-HOUR_MS / 60 - 10 * HOUR_MS));
    const earlier = await addTask({ title: "Two weeks ago", categoryId: work });
    await complete(earlier.id, at(-14 * DAY_MS), at(-14 * DAY_MS - 20 * HOUR_MS));
    const previousWeek = await addTask({ title: "Nine days ago" });
    await complete(previousWeek.id, at(-9 * DAY_MS), at(-9 * DAY_MS));
    await addTask({ title: "Missed", categoryId: work, dueAt: at(-HOUR_MS / 60) });
    const moved = await addTask({ title: "Moved", dueAt: at(DAY_MS) });
    await patch(moved.id, { dueAt: at(2 * DAY_MS) }).expect(200);
    await patch(moved.id, { dueAt: at(3 * DAY_MS) }).expect(200);

    const week = (await get("/api/insights/stats?period=week")).body.stats;
    expect(week.totals).toEqual({ completed: 1, previousCompleted: 1, deferred: 1, averageLeadHours: 10 });
    expect(week.categories).toEqual([{ id: work, name: "Work", completed: 1, total: 2, rate: 0.5 }]);
    expect(week.days).toHaveLength(7);
    expect(week.days.reduce((sum: number, d: { completed: number }) => sum + d.completed, 0)).toBe(1);
    expect(week.enoughHistory).toBe(true);

    const month = (await get("/api/insights/stats?period=month")).body.stats;
    expect(month.totals).toMatchObject({ completed: 3, averageLeadHours: 10 });
    expect(month.days).toHaveLength(30);
  });

  it("answers for a new account and says there is little history", async () => {
    const { stats } = (await get("/api/insights/stats")).body;
    expect(stats).toMatchObject({ period: "week", categories: [], enoughHistory: false });
    expect(stats.totals).toEqual({ completed: 0, previousCompleted: 0, deferred: 0, averageLeadHours: null });
  });
});

describe("re-evaluation", () => {
  it("proposes a category and priority without changing the task, then applies them when accepted", async () => {
    const task = await addTask({ title: "Old title", priorityScore: 5 });
    const evaluated = await request(ctx.app)
      .post("/api/ai/evaluate")
      .set(auth())
      .send({ title: "Study for finals", description: "chapters 1-4" })
      .expect(200);
    const { proposal } = evaluated.body;
    expect(proposal).toMatchObject({ categoryName: "Academic", importance: 5, priorityScore: 77 });
    expect(ctx.ai.evaluateCalls[0]).toMatchObject({ title: "Study for finals", description: "chapters 1-4" });
    expect((await get(`/api/tasks/${task.id}`)).body.task).toMatchObject({ priorityScore: 5, importance: 3 });

    const accepted = await patch(task.id, {
      categoryId: proposal.categoryId,
      importance: proposal.importance,
      fromEvaluation: true,
    }).expect(200);
    expect(accepted.body.task).toMatchObject({
      categoryName: "Academic",
      categoryOverridden: false,
      priorityOverridden: false,
      priorityScore: 77,
      importance: 5,
    });
  });

  it("accepts an evaluation only with its category and importance, and never with a fixed score", async () => {
    const task = await addTask({ title: "Mine", priorityScore: 5 });
    const { categoryId } = task;
    await patch(task.id, { title: "New", fromEvaluation: true }).expect(400);
    await patch(task.id, { categoryId, importance: 4, priorityScore: 60, fromEvaluation: true }).expect(400);
    expect((await get(`/api/tasks/${task.id}`)).body.task).toMatchObject({ title: "Mine", priorityOverridden: true });
  });

  it("keeps a manual priority and category through ordinary edits", async () => {
    const task = await addTask({ title: "Mine", priorityScore: 5 });
    const work = (await get("/api/categories")).body.categories.find((c: { name: string }) => c.name === "Work").id;
    await patch(task.id, { categoryId: work }).expect(200);
    const edited = await patch(task.id, { title: "Mine, renamed", dueAt: at(HOUR_MS) }).expect(200);
    expect(edited.body.task).toMatchObject({ priorityScore: 5, priorityOverridden: true, categoryOverridden: true });
  });

  it("shares the daily limit with natural-language entry and refunds failures", async () => {
    const evaluate = () => request(ctx.app).post("/api/ai/evaluate").set(auth()).send({ title: "x" });
    ctx.ai.available = false;
    await evaluate().expect(503);
    ctx.ai.available = true;
    await evaluate().expect(200);
    await evaluate().expect(200);
    await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "x" }).expect(200);
    await evaluate().expect(429);
    await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "x" }).expect(429);
  });
});

describe("priority refresh", () => {
  const age = () => ctx.db.query("UPDATE tasks SET scored_at = now() - interval '2 hours'");
  const scoreOf = async (id: string) => (await get(`/api/tasks/${id}`)).body.task.priorityScore;

  it("re-scores open tasks once an hour and leaves manual and finished ones alone", async () => {
    const open = await addTask({ title: "Open", dueAt: at(DAY_MS) });
    const pinned = await addTask({ title: "Pinned", priorityScore: 12 });
    const done = await addTask({ title: "Done" });
    await complete(done.id, at(0));
    expect(await rescoreStaleTasks(ctx.db, ctx.ai)).toBe(0);
    await age();
    expect(await rescoreStaleTasks(ctx.db, ctx.ai)).toBe(1);
    expect(await scoreOf(open.id)).toBe(91);
    expect(await scoreOf(pinned.id)).toBe(12);
    expect(await rescoreStaleTasks(ctx.db, ctx.ai)).toBe(0);
  });

  it("does not re-plan reminders, while a manual priority change does", async () => {
    const task = await addTask({ title: "Open", dueAt: at(DAY_MS) });
    const planned = async () =>
      (await ctx.db.query<{ planned: boolean }>("SELECT reminders_planned_at IS NOT NULL AS planned FROM tasks")).rows[0]!
        .planned;
    await ctx.db.query("UPDATE tasks SET reminders_planned_at = now()");
    await age();
    await rescoreStaleTasks(ctx.db, ctx.ai);
    expect(await planned()).toBe(true);
    await patch(task.id, { priorityScore: 20 }).expect(200);
    expect(await planned()).toBe(false);
  });

  it("stops quietly when the AI service is down and works through large backlogs", async () => {
    await ctx.db.query(
      `INSERT INTO tasks (user_id, category_id, title, scored_at)
       SELECT $1, (SELECT category_id FROM categories WHERE user_id = $1 LIMIT 1), 'T' || n, now() - interval '2 hours'
       FROM generate_series(1, 1200) n`,
      [userId],
    );
    ctx.ai.available = false;
    expect(await rescoreStaleTasks(ctx.db, ctx.ai)).toBe(0);
    ctx.ai.available = true;
    expect(await rescoreStaleTasks(ctx.db, ctx.ai)).toBe(1200);
  });
});
