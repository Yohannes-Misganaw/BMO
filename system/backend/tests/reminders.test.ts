import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQuota } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { PushMessage, PushSender } from "../src/modules/notifications/push.js";
import { MAX_PUSH_CYCLES, ReminderScheduler } from "../src/modules/notifications/scheduler.js";
import { duePhrase } from "../src/modules/notifications/wording.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

class FakePushSender implements PushSender {
  readonly configured = true;
  failuresLeft = 0;
  sends: { tokens: string[]; message: PushMessage }[] = [];
  duringSend: (() => Promise<void>) | null = null;
  rejectingTokens = new Set<string>();

  async send(tokens: string[], message: PushMessage): Promise<{ failedTokens: string[] }> {
    this.sends.push({ tokens, message });
    if (this.duringSend) await this.duringSend();
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new Error("push service down");
    }
    const failedTokens = tokens.filter((token) => this.rejectingTokens.has(token));
    for (const token of failedTokens) this.rejectingTokens.delete(token);
    return { failedTokens };
  }
}

let ctx: TestContext;
let push: FakePushSender;
let scheduler: ReminderScheduler;
let token: string;
let userId: string;

const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();
const auth = (t = token) => ({ authorization: `Bearer ${t}` });
const phrase = (due: string, at: string) => duePhrase(new Date(due), new Date(at), "UTC");

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  ctx.ai.available = true;
  ctx.ai.reminderMode = "one-hour-before";
  ctx.ai.reminderCalls = [];
  ctx.ai.duringReminderPlan = null;
  push = new FakePushSender();
  scheduler = new ReminderScheduler(ctx.db, ctx.ai, createQuota(ctx.db, loadConfig()), push, {
    push: { attempts: 3, baseDelayMs: 0 },
    batchSize: 50,
  });
  const user = await registerUser(ctx.app);
  token = user.accessToken;
  userId = user.userId;
  await setPreferences({ windowStart: "00:00", windowEnd: "24:00" });
});
afterAll(async () => {
  await ctx.db.end();
});

async function createTask(body: Record<string, unknown>, t = token) {
  return (await request(ctx.app).post("/api/tasks").set(auth(t)).send(body).expect(201)).body.task;
}

async function setPreferences(body: Record<string, unknown>) {
  return (await request(ctx.app).patch("/api/preferences").set(auth()).send(body).expect(200)).body.preferences;
}

async function remindersFor(taskId: string) {
  const res = await request(ctx.app).get(`/api/reminders?taskId=${taskId}`).set(auth()).expect(200);
  return res.body.reminders as { id: string; scheduledAt: string; status: string; message: string }[];
}

async function makeDue(reminderId?: string) {
  await ctx.db.query(
    "UPDATE reminders SET scheduled_at = now() - interval '1 second' WHERE ($1::uuid IS NULL OR reminder_id = $1)",
    [reminderId ?? null],
  );
}

async function notifications(t = token) {
  return (await request(ctx.app).get("/api/notifications").set(auth(t)).expect(200)).body;
}

async function deliverOne(title = "Lab report") {
  const task = await createTask({ title, dueAt: inHours(30) });
  await scheduler.planPending();
  await makeDue();
  expect(await scheduler.deliverDue()).toBe(1);
  return { task, notification: (await notifications()).notifications[0] };
}

async function aiCalls() {
  const used = await ctx.db.query("SELECT count(*)::int AS n FROM ai_usage_log WHERE operation = 'reminders'");
  return used.rows[0].n as number;
}

describe("planning reminders", () => {
  it("lists every planned reminder for a device, with the channel choice of its category", async () => {
    const quiet = await createTask({ title: "Quiet", dueAt: inHours(30) });
    const loud = await createTask({ title: "Loud", dueAt: inHours(40) });
    const other = (await request(ctx.app).post("/api/categories").set(auth()).send({ name: "Silent" }).expect(201)).body.category;
    await request(ctx.app).patch(`/api/tasks/${quiet.id}`).set(auth()).send({ categoryId: other.id }).expect(200);
    await setPreferences({ channels: { inApp: true, push: true, browser: false }, maxDailyReminders: 7 });
    await request(ctx.app)
      .put(`/api/preferences/categories/${other.id}`)
      .set(auth())
      .send({ windowStart: null, windowEnd: null, maxRemindersPerTask: null, channels: { inApp: true, push: false, browser: false } })
      .expect(200);
    await scheduler.planPending();
    const stranger = await registerUser(ctx.app);

    const { body } = await request(ctx.app).get("/api/reminders").set(auth()).expect(200);
    expect(body).toMatchObject({ maxDailyReminders: 7, deliveredToday: 0 });
    expect(new Set(body.reminders.map((r: { taskId: string; push: boolean }) => `${r.taskId} ${r.push}`))).toEqual(
      new Set([`${quiet.id} false`, `${loud.id} true`]),
    );
    expect(body.reminders[0]).toMatchObject({ title: expect.any(String), dueAt: expect.any(String), message: expect.any(String) });
    const theirs = await request(ctx.app).get("/api/reminders").set(auth(stranger.accessToken)).expect(200);
    expect(theirs.body).toEqual({ reminders: [], maxDailyReminders: 10, deliveredToday: 0 });
  });

  it("plans reminders for open tasks due within two weeks, once", async () => {
    const soon = await createTask({ title: "Lab report", dueAt: inHours(30) });
    await createTask({ title: "Far away", dueAt: inHours(24 * 30) });
    await createTask({ title: "Undated" });
    const done = await createTask({ title: "Done", dueAt: inHours(30) });
    await request(ctx.app).patch(`/api/tasks/${done.id}`).set(auth()).send({ isCompleted: true }).expect(200);

    expect(await scheduler.planPending()).toBe(1);
    const reminders = await remindersFor(soon.id);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]!.message).toBe(`“Lab report” is ${phrase(soon.dueAt, reminders[0]!.scheduledAt)}. Start on Lab report.`);
    expect(new Date(reminders[0]!.scheduledAt).getTime()).toBe(new Date(soon.dueAt).getTime() - HOUR);

    expect(await scheduler.planPending()).toBe(0);
    expect(ctx.ai.reminderCalls).toHaveLength(1);
  });

  it("sends the effective window and reminder limit, with category overrides winning", async () => {
    await setPreferences({ windowStart: "07:00", windowEnd: "22:00", maxRemindersPerTask: 3 });
    const categories = (await request(ctx.app).get("/api/categories").set(auth()).expect(200)).body.categories;
    const [overridden, plain] = categories;
    await request(ctx.app)
      .put(`/api/preferences/categories/${overridden.id}`)
      .set(auth())
      .send({ windowStart: "09:00", windowEnd: "17:00", maxRemindersPerTask: 1, channels: null })
      .expect(200);
    await createTask({ title: "Overridden", dueAt: inHours(30), categoryId: overridden.id });
    await createTask({ title: "Plain", dueAt: inHours(31), categoryId: plain.id });
    await scheduler.planPending();

    const byTitle = Object.fromEntries(ctx.ai.reminderCalls.map((c) => [c.task.title, c]));
    expect(byTitle.Overridden).toMatchObject({ windowStart: "09:00", windowEnd: "17:00", maxReminders: 1 });
    expect(byTitle.Plain).toMatchObject({ windowStart: "07:00", windowEnd: "22:00", maxReminders: 3, timezone: "UTC" });
  });

  it("falls back to one reminder a day before when the AI is down, without using quota", async () => {
    ctx.ai.reminderMode = "down";
    const task = await createTask({ title: "Essay", dueAt: inHours(72) });
    await scheduler.planPending();
    const reminders = await remindersFor(task.id);
    expect(reminders).toHaveLength(1);
    expect(new Date(reminders[0]!.scheduledAt).getTime()).toBe(new Date(task.dueAt).getTime() - 24 * HOUR);
    expect(reminders[0]!.message).toBe(`“Essay” is ${phrase(task.dueAt, reminders[0]!.scheduledAt)}.`);
    expect(await aiCalls()).toBe(0);
  });

  it("uses the fallback without calling the AI once the reminder quota is spent", async () => {
    for (let i = 0; i < 4; i += 1) await createTask({ title: `Task ${i}`, dueAt: inHours(30 + i) });
    await scheduler.planPending();
    expect(ctx.ai.reminderCalls).toHaveLength(3);
    const sources = await ctx.db.query("SELECT source, count(*)::int AS n FROM reminders GROUP BY source ORDER BY source");
    expect(sources.rows).toEqual([
      { source: "openai", n: 3 },
      { source: "rules", n: 1 },
    ]);
  });

  it("schedules nothing when the reminder limit is zero", async () => {
    await setPreferences({ maxRemindersPerTask: 0 });
    const task = await createTask({ title: "Quiet", dueAt: inHours(30) });
    expect(await scheduler.planPending()).toBe(1);
    expect(await remindersFor(task.id)).toEqual([]);
    expect(ctx.ai.reminderCalls).toHaveLength(0);
  });

  it("replans when the due date moves but not when only the description changes", async () => {
    const task = await createTask({ title: "Lab report", dueAt: inHours(30) });
    await scheduler.planPending();
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ description: "Use the new template" }).expect(200);
    expect(await scheduler.planPending()).toBe(0);

    const moved = inHours(50);
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ dueAt: moved }).expect(200);
    expect(await scheduler.planPending()).toBe(1);
    const reminders = await remindersFor(task.id);
    expect(reminders).toHaveLength(1);
    expect(new Date(reminders[0]!.scheduledAt).getTime()).toBe(new Date(moved).getTime() - HOUR);
  });

  it("cancels pending reminders when the task is completed and plans again when it is reopened", async () => {
    const task = await createTask({ title: "Lab report", dueAt: inHours(30) });
    await scheduler.planPending();
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ isCompleted: true }).expect(200);
    expect(await remindersFor(task.id)).toEqual([]);
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ isCompleted: false }).expect(200);
    await scheduler.planPending();
    expect(await remindersFor(task.id)).toHaveLength(1);
  });

  it("discards a plan when the task changes while it is being planned", async () => {
    const task = await createTask({ title: "Lab report", dueAt: inHours(30) });
    const moved = inHours(60);
    ctx.ai.duringReminderPlan = async () => {
      ctx.ai.duringReminderPlan = null;
      await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ dueAt: moved }).expect(200);
    };
    expect(await scheduler.planPending()).toBe(0);
    expect(await remindersFor(task.id)).toEqual([]);
    expect(await scheduler.planPending()).toBe(1);
    const reminders = await remindersFor(task.id);
    expect(new Date(reminders[0]!.scheduledAt).getTime()).toBe(new Date(moved).getTime() - HOUR);
  });

  it("drops pending and snoozed reminders when the deadline is cleared or moved past the horizon", async () => {
    const cleared = await createTask({ title: "Cleared", dueAt: inHours(30) });
    const moved = await createTask({ title: "Moved", dueAt: inHours(31) });
    await scheduler.planPending();
    await ctx.db.query("UPDATE reminders SET status = 'snoozed' WHERE task_id = $1", [moved.id]);
    await request(ctx.app).patch(`/api/tasks/${cleared.id}`).set(auth()).send({ dueAt: null }).expect(200);
    await request(ctx.app).patch(`/api/tasks/${moved.id}`).set(auth()).send({ dueAt: inHours(24 * 30) }).expect(200);
    await scheduler.planPending();
    expect((await ctx.db.query("SELECT count(*)::int AS n FROM reminders")).rows[0].n).toBe(0);
  });

  it("waits an hour after a delivery before reminding again when a task is re-planned", async () => {
    const task = await createTask({ title: "Lab report", dueAt: inHours(1.5) });
    await scheduler.planPending();
    await makeDue();
    expect(await scheduler.deliverDue()).toBe(1);
    await setPreferences({ windowStart: "00:01" });
    expect(await scheduler.planPending()).toBe(1);
    const delivered = await ctx.db.query<{ at: Date }>("SELECT delivered_at AS at FROM reminders WHERE delivered_at IS NOT NULL");
    const pending = await remindersFor(task.id);
    expect(pending).toHaveLength(1);
    const at = new Date(pending[0]!.scheduledAt).getTime();
    expect(at).toBeGreaterThanOrEqual(delivered.rows[0]!.at.getTime() + HOUR);
    expect(at).toBeLessThan(new Date(task.dueAt).getTime());
  });

  it("plans nothing more when the deadline falls inside the hour after a delivery", async () => {
    const task = await createTask({ title: "Lab report", dueAt: inHours(0.75) });
    await scheduler.planPending();
    await makeDue();
    expect(await scheduler.deliverDue()).toBe(1);
    await setPreferences({ windowStart: "00:01" });
    expect(await scheduler.planPending()).toBe(1);
    expect(await remindersFor(task.id)).toHaveLength(0);
  });

  it("plans again after the scheduler is stopped and restarted", async () => {
    await scheduler.start(HOUR)();
    const task = await createTask({ title: "Lab report", dueAt: inHours(30) });
    const stop = scheduler.start(HOUR);
    try {
      await expect.poll(async () => (await remindersFor(task.id)).length, { timeout: 5000 }).toBe(1);
    } finally {
      await stop();
    }
  });

  it("does not re-plan for a title change or a channel-only category change", async () => {
    const categories = (await request(ctx.app).get("/api/categories").set(auth()).expect(200)).body.categories;
    const task = await createTask({ title: "Lab report", dueAt: inHours(30), categoryId: categories[0].id });
    await scheduler.planPending();
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ title: "Lab report v2" }).expect(200);
    await request(ctx.app)
      .put(`/api/preferences/categories/${categories[0].id}`)
      .set(auth())
      .send({ windowStart: null, windowEnd: null, maxRemindersPerTask: null, channels: { inApp: true, push: false, browser: false } })
      .expect(200);
    expect(await scheduler.planPending()).toBe(0);
    await request(ctx.app)
      .put(`/api/preferences/categories/${categories[0].id}`)
      .set(auth())
      .send({ windowStart: null, windowEnd: null, maxRemindersPerTask: 1, channels: null })
      .expect(200);
    expect(await scheduler.planPending()).toBe(1);
  });

  it("keeps planning and delivering when the AI planner fails unexpectedly", async () => {
    const original = ctx.ai.planReminders.bind(ctx.ai);
    ctx.ai.planReminders = async () => {
      throw new TypeError("bad response");
    };
    try {
      const task = await createTask({ title: "Essay", dueAt: inHours(72) });
      expect(await scheduler.planPending()).toBe(1);
      expect(await remindersFor(task.id)).toHaveLength(1);
      expect(await aiCalls()).toBe(0);
    } finally {
      ctx.ai.planReminders = original;
    }
  });

  it("replans the user's tasks when the delivery window changes", async () => {
    await createTask({ title: "Lab report", dueAt: inHours(30) });
    await scheduler.planPending();
    await setPreferences({ maxDailyReminders: 5 });
    expect(await scheduler.planPending()).toBe(0);
    await setPreferences({ windowStart: "06:00" });
    expect(await scheduler.planPending()).toBe(1);
  });
});

describe("delivering reminders", () => {
  it("delivers due reminders to the notification center and tracks unread", async () => {
    const { task, notification } = await deliverOne();
    expect(notification).toMatchObject({
      task: { id: task.id, title: "Lab report", isCompleted: false },
      message: expect.stringMatching(/^“Lab report” is due .+\. Start on Lab report\.$/),
      readAt: null,
      channels: { inApp: true, push: true, browser: true },
    });
    expect((await notifications()).unreadCount).toBe(1);
    await request(ctx.app).post("/api/notifications/read").set(auth()).send({}).expect(204);
    expect((await notifications()).unreadCount).toBe(0);
  });

  it("lists notifications with the in-app channel off for the browser, without counting them as unread", async () => {
    await setPreferences({ channels: { inApp: false, push: false, browser: true } });
    await createTask({ title: "Lab report", dueAt: inHours(30) });
    await scheduler.planPending();
    await makeDue();
    expect(await scheduler.deliverDue()).toBe(1);
    const body = await notifications();
    expect(body.notifications).toHaveLength(1);
    expect(body.notifications[0].channels).toEqual({ inApp: false, push: false, browser: true });
    expect(body.unreadCount).toBe(0);
  });

  it("defers a reminder that comes due outside the delivery window to the next window start", async () => {
    const hour = new Date().getUTCHours();
    const start = hour <= 20 ? hour + 2 : 1;
    const pad = (n: number) => String(n).padStart(2, "0");
    await setPreferences({ windowStart: `${pad(start)}:00`, windowEnd: `${pad(start + 1)}:00` });
    await createTask({ title: "Lab report", dueAt: inHours(40) });
    await scheduler.planPending();
    await makeDue();
    expect(await scheduler.deliverDue()).toBe(0);
    const row = await ctx.db.query<{ at: Date }>("SELECT scheduled_at AS at FROM reminders");
    const at = row.rows[0]!.at;
    expect(at.getTime()).toBeGreaterThan(Date.now());
    expect(at.getUTCHours()).toBe(start);
    expect(at.getUTCMinutes()).toBe(0);
  });

  it("holds reminders beyond the daily cap until tomorrow", async () => {
    await setPreferences({ maxDailyReminders: 1 });
    await createTask({ title: "First", dueAt: inHours(30) });
    await createTask({ title: "Second", dueAt: inHours(31) });
    await scheduler.planPending();
    await makeDue();
    expect(await scheduler.deliverDue()).toBe(1);
    const held = await ctx.db.query<{ at: Date }>("SELECT scheduled_at AS at FROM reminders WHERE status = 'scheduled'");
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    expect(held.rows[0]!.at.getTime()).toBe(tomorrow.getTime());
  });

  it("writes the message at delivery time, so a late reminder reads correctly", async () => {
    const task = await createTask({ title: "Essay", dueAt: inHours(30) });
    await scheduler.planPending();
    await ctx.db.query("UPDATE tasks SET due_at = now() - interval '2 hours' WHERE task_id = $1", [task.id]);
    await ctx.db.query(
      `INSERT INTO reminders (task_id, user_id, scheduled_at, guidance) VALUES ($1, $2, now() - interval '1 minute', 'Wrap it up.')`,
      [task.id, userId],
    );
    expect(await scheduler.deliverDue()).toBe(1);
    const [notification] = (await notifications()).notifications;
    expect(notification.message).toMatch(/^“Essay” is overdue since .+\. Wrap it up\.$/);
  });

  it("counts dismissed deliveries towards the daily cap", async () => {
    await setPreferences({ maxDailyReminders: 1 });
    const { notification } = await deliverOne("First");
    await request(ctx.app).post(`/api/notifications/${notification.id}/dismiss`).set(auth()).expect(204);
    await createTask({ title: "Second", dueAt: inHours(31) });
    await scheduler.planPending();
    await makeDue();
    expect(await scheduler.deliverDue()).toBe(0);
  });

  it("skips reminders for tasks completed in the meantime", async () => {
    const task = await createTask({ title: "Lab report", dueAt: inHours(30) });
    await scheduler.planPending();
    await makeDue();
    await ctx.db.query("UPDATE tasks SET is_completed = true WHERE task_id = $1", [task.id]);
    expect(await scheduler.deliverDue()).toBe(0);
    expect((await notifications()).notifications).toEqual([]);
  });
});

describe("snooze and dismiss", () => {
  it("snoozes for fifteen minutes or an hour and delivers again afterwards", async () => {
    const { notification } = await deliverOne();
    const res = await request(ctx.app)
      .post(`/api/notifications/${notification.id}/snooze`)
      .set(auth())
      .send({ preset: "15m" })
      .expect(200);
    const until = new Date(res.body.snoozedUntil).getTime();
    expect(Math.abs(until - (Date.now() + 15 * 60_000))).toBeLessThan(5_000);
    expect((await notifications()).notifications).toEqual([]);

    await makeDue(notification.id);
    expect(await scheduler.deliverDue()).toBe(1);
    const again = (await notifications()).notifications[0];
    expect(again.id).toBe(notification.id);
    expect(again.readAt).toBeNull();

    const hour = await request(ctx.app)
      .post(`/api/notifications/${notification.id}/snooze`)
      .set(auth())
      .send({ preset: "1h" })
      .expect(200);
    expect(Math.abs(new Date(hour.body.snoozedUntil).getTime() - (Date.now() + HOUR))).toBeLessThan(5_000);
  });

  it("snoozes until the start of the next morning's window", async () => {
    await setPreferences({ windowStart: "08:00", windowEnd: "24:00" });
    const task = await createTask({ title: "Lab report", dueAt: inHours(30) });
    await ctx.db.query(
      `INSERT INTO reminders (task_id, user_id, scheduled_at, message, status, delivered_at)
       VALUES ($1, $2, now(), 'Hello', 'delivered', now())`,
      [task.id, userId],
    );
    const [notification] = (await notifications()).notifications;
    const res = await request(ctx.app)
      .post(`/api/notifications/${notification.id}/snooze`)
      .set(auth())
      .send({ preset: "morning" })
      .expect(200);
    const until = new Date(res.body.snoozedUntil);
    const now = new Date();
    const expected = new Date(now);
    expected.setUTCHours(8, 0, 0, 0);
    if (now.getUTCHours() >= 8) expected.setUTCDate(expected.getUTCDate() + 1);
    expect(until.toISOString()).toBe(expected.toISOString());
  });

  it("uses the category's own window for the next morning", async () => {
    const categories = (await request(ctx.app).get("/api/categories").set(auth()).expect(200)).body.categories;
    await request(ctx.app)
      .put(`/api/preferences/categories/${categories[0].id}`)
      .set(auth())
      .send({ windowStart: "06:00", windowEnd: "24:00", maxRemindersPerTask: null, channels: null })
      .expect(200);
    await setPreferences({ windowStart: "09:00", windowEnd: "24:00" });
    const task = await createTask({ title: "Gym", dueAt: inHours(30), categoryId: categories[0].id });
    await ctx.db.query(
      `INSERT INTO reminders (task_id, user_id, scheduled_at, message, status, delivered_at)
       VALUES ($1, $2, now(), 'Hello', 'delivered', now())`,
      [task.id, userId],
    );
    const [notification] = (await notifications()).notifications;
    const res = await request(ctx.app)
      .post(`/api/notifications/${notification.id}/snooze`)
      .set(auth())
      .send({ preset: "morning" })
      .expect(200);
    const until = new Date(res.body.snoozedUntil);
    expect([until.getUTCHours(), until.getUTCMinutes()]).toEqual([6, 0]);
  });

  it("pages through older notifications", async () => {
    for (let i = 0; i < 52; i += 1) {
      const task = await createTask({ title: `Task ${i}`, dueAt: inHours(30) });
      await ctx.db.query(
        `INSERT INTO reminders (task_id, user_id, scheduled_at, message, status, delivered_at)
         VALUES ($1, $2, now(), 'Hi', 'delivered', now() - make_interval(mins => $3))`,
        [task.id, userId, i],
      );
    }
    const first = await notifications();
    expect(first.notifications).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    const before = encodeURIComponent(first.notifications.at(-1).deliveredAt);
    const next = (await request(ctx.app).get(`/api/notifications?before=${before}`).set(auth()).expect(200)).body;
    expect(next.notifications.map((n: { task: { title: string } }) => n.task.title)).toEqual(["Task 50", "Task 51"]);
    expect(next.hasMore).toBe(false);
  });

  it("accepts a custom future time and rejects past or far-off ones", async () => {
    const { notification } = await deliverOne();
    const url = `/api/notifications/${notification.id}/snooze`;
    await request(ctx.app).post(url).set(auth()).send({ until: inHours(-1) }).expect(400);
    await request(ctx.app).post(url).set(auth()).send({ until: inHours(24 * 400) }).expect(400);
    await request(ctx.app).post(url).set(auth()).send({ preset: "2h" }).expect(400);
    const custom = inHours(5);
    const res = await request(ctx.app).post(url).set(auth()).send({ until: custom }).expect(200);
    expect(res.body.snoozedUntil).toBe(custom);
  });

  it("dismisses without completing the task", async () => {
    const { task, notification } = await deliverOne();
    await request(ctx.app).post(`/api/notifications/${notification.id}/dismiss`).set(auth()).expect(204);
    expect((await notifications()).notifications).toEqual([]);
    const fresh = await request(ctx.app).get(`/api/tasks/${task.id}`).set(auth()).expect(200);
    expect(fresh.body.task.isCompleted).toBe(false);
    await request(ctx.app).post(`/api/notifications/${notification.id}/snooze`).set(auth()).send({ preset: "15m" }).expect(404);
    await request(ctx.app).post(`/api/notifications/${notification.id}/dismiss`).set(auth()).expect(404);
  });

  it("keeps notifications private to their owner", async () => {
    const { notification } = await deliverOne();
    const other = await registerUser(ctx.app);
    expect((await notifications(other.accessToken)).notifications).toEqual([]);
    await request(ctx.app)
      .post(`/api/notifications/${notification.id}/snooze`)
      .set(auth(other.accessToken))
      .send({ preset: "15m" })
      .expect(404);
    await request(ctx.app).post(`/api/notifications/${notification.id}/dismiss`).set(auth(other.accessToken)).expect(404);
    await request(ctx.app).post("/api/notifications/read").set(auth(other.accessToken)).send({}).expect(204);
    expect((await notifications()).unreadCount).toBe(1);
  });
});

describe("push delivery", () => {
  const registerDevice = () =>
    request(ctx.app).post("/api/devices").set(auth()).send({ token: "device-1", platform: "android" }).expect(204);

  it("holds a queued push while the account is suspended", async () => {
    await registerDevice();
    await deliverOne();
    await ctx.db.query("UPDATE users SET account_status = 'suspended'");
    expect(await scheduler.sendPendingPush()).toBe(0);
    await ctx.db.query("UPDATE users SET account_status = 'active'");
    expect(await scheduler.sendPendingPush()).toBe(1);
  });

  it("pushes to registered devices, retrying with backoff inside one cycle", async () => {
    await registerDevice();
    push.failuresLeft = 2;
    await deliverOne();
    expect(await scheduler.sendPendingPush()).toBe(1);
    expect(push.sends).toHaveLength(3);
    expect(push.sends[0]).toMatchObject({
      tokens: ["device-1"],
      message: { title: "Lab report", body: expect.stringMatching(/^“Lab report” is due /) },
    });
    expect(await scheduler.sendPendingPush()).toBe(0);
  });

  it("does not lock the reminder while sending, so it can be dismissed mid-send", async () => {
    await registerDevice();
    const { notification } = await deliverOne();
    push.duringSend = async () => {
      push.duringSend = null;
      await request(ctx.app).post(`/api/notifications/${notification.id}/dismiss`).set(auth()).expect(204);
    };
    expect(await scheduler.sendPendingPush()).toBe(1);
    const row = await ctx.db.query("SELECT status, push_pending FROM reminders");
    expect(row.rows[0]).toEqual({ status: "dismissed", push_pending: false });
  });

  it("queues a failed push for later cycles and gives up after the limit", async () => {
    await registerDevice();
    push.failuresLeft = 1000;
    await deliverOne();
    for (let cycle = 1; cycle <= MAX_PUSH_CYCLES; cycle += 1) {
      expect(await scheduler.sendPendingPush()).toBe(0);
      const row = await ctx.db.query("SELECT push_cycles, push_pending, last_error FROM reminders");
      expect(row.rows[0]).toEqual({
        push_cycles: cycle,
        push_pending: cycle < MAX_PUSH_CYCLES,
        last_error: "push service down",
      });
    }
    expect(push.sends).toHaveLength(3 * MAX_PUSH_CYCLES);
  });

  it("does not queue a push without a device or with the push channel off", async () => {
    await deliverOne("No device");
    await registerDevice();
    await setPreferences({ channels: { inApp: true, push: false, browser: true } });
    await deliverOne("Push off");
    const pending = await ctx.db.query("SELECT count(*)::int AS n FROM reminders WHERE push_pending");
    expect(pending.rows[0].n).toBe(0);
  });

  it("retries only the devices that failed", async () => {
    await registerDevice();
    await request(ctx.app).post("/api/devices").set(auth()).send({ token: "device-2", platform: "ios" }).expect(204);
    push.rejectingTokens.add("device-2");
    await deliverOne();
    expect(await scheduler.sendPendingPush()).toBe(1);
    expect(push.sends.map((s) => [...s.tokens].sort())).toEqual([["device-1", "device-2"], ["device-2"]]);
  });

  it("records a failed cycle even when the sender rejects with a non-error value", async () => {
    await registerDevice();
    await deliverOne();
    push.duringSend = async () => {
      throw null;
    };
    expect(await scheduler.sendPendingPush()).toBe(0);
    const row = await ctx.db.query("SELECT push_cycles, last_error, push_claimed_until FROM reminders");
    expect(row.rows[0]).toEqual({ push_cycles: 1, last_error: "null", push_claimed_until: null });
  });

  it("refuses to move another account's device", async () => {
    await registerDevice();
    const other = await registerUser(ctx.app);
    await request(ctx.app)
      .post("/api/devices")
      .set(auth(other.accessToken))
      .send({ token: "device-1", platform: "android" })
      .expect(409);
    const owner = await ctx.db.query("SELECT user_id FROM push_devices WHERE token = 'device-1'");
    expect(owner.rows[0].user_id).toBe(userId);
  });

  it("removes a device only for its owner", async () => {
    await registerDevice();
    const other = await registerUser(ctx.app);
    await request(ctx.app).delete("/api/devices/device-1").set(auth(other.accessToken)).expect(204);
    expect((await ctx.db.query("SELECT count(*)::int AS n FROM push_devices")).rows[0].n).toBe(1);
    await request(ctx.app).delete("/api/devices/device-1").set(auth()).expect(204);
    expect((await ctx.db.query("SELECT count(*)::int AS n FROM push_devices")).rows[0].n).toBe(0);
  });
});

describe("notification preferences", () => {
  it("validates windows and limits, and resets to defaults", async () => {
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ windowStart: "24:00" }).expect(400);
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ windowEnd: "00:00" }).expect(400);
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ windowStart: "10:00", windowEnd: "09:00" }).expect(400);
    await request(ctx.app).patch("/api/preferences").set(auth()).send({ maxRemindersPerTask: 6 }).expect(400);
    await setPreferences({ maxRemindersPerTask: 4, channels: { inApp: true, push: false, browser: false } });

    const categories = (await request(ctx.app).get("/api/categories").set(auth()).expect(200)).body.categories;
    const url = `/api/preferences/categories/${categories[0].id}`;
    await request(ctx.app)
      .put(url)
      .set(auth())
      .send({ windowStart: "18:00", windowEnd: "09:00", maxRemindersPerTask: null, channels: null })
      .expect(400);
    await request(ctx.app)
      .put(url)
      .set(auth())
      .send({ windowStart: "18:00", windowEnd: null, maxRemindersPerTask: null, channels: null })
      .expect(400);
    await request(ctx.app)
      .put(url)
      .set(auth())
      .send({ windowStart: null, windowEnd: null, maxRemindersPerTask: 1, channels: null })
      .expect(200);

    const reset = await request(ctx.app).post("/api/preferences/notifications/reset").set(auth()).expect(200);
    expect(reset.body.preferences).toMatchObject({
      windowStart: "08:00",
      windowEnd: "21:00",
      maxRemindersPerTask: 2,
      maxDailyReminders: 10,
      channels: { inApp: true, push: true, browser: true },
    });
    const after = await request(ctx.app).get("/api/preferences").set(auth()).expect(200);
    expect(after.body.categoryOverrides).toEqual([]);
  });

  it("rejects overrides for another user's category", async () => {
    const other = await registerUser(ctx.app);
    const categories = (await request(ctx.app).get("/api/categories").set(auth(other.accessToken)).expect(200)).body
      .categories;
    await request(ctx.app)
      .put(`/api/preferences/categories/${categories[0].id}`)
      .set(auth())
      .send({ windowStart: null, windowEnd: null, maxRemindersPerTask: 1, channels: null })
      .expect(404);
  });
});
