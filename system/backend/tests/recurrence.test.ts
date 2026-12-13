import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { anchoredRule, nextOccurrence } from "../src/modules/tasks/recurrence.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;

const auth = () => ({ authorization: `Bearer ${token}` });
const DAY = 86_400_000;

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  ctx.ai.available = true;
  token = (await registerUser(ctx.app, { timezone: "Africa/Addis_Ababa" })).accessToken;
});
afterAll(async () => {
  await ctx.db.end();
});

describe("nextOccurrence", () => {
  const at = (iso: string) => new Date(iso);

  it("clamps monthly dates to the month's last day without drifting", async () => {
    const rule = anchoredRule({ unit: "month", interval: 1 }, at("2027-01-31T09:00:00Z"), 0);
    const now = at("2027-01-31T10:00:00Z");
    const feb = await nextOccurrence(ctx.db, rule, "UTC", 1, now);
    expect(feb).toEqual({ index: 1, dueAt: at("2027-02-28T09:00:00Z") });
    const mar = await nextOccurrence(ctx.db, rule, "UTC", 2, now);
    expect(mar).toEqual({ index: 2, dueAt: at("2027-03-31T09:00:00Z") });
  });

  it("keeps the local wall-clock time across a daylight-saving change", async () => {
    const rule = anchoredRule({ unit: "day", interval: 1 }, at("2027-03-13T14:00:00Z"), 0);
    const next = await nextOccurrence(ctx.db, rule, "America/New_York", 1, at("2027-03-13T15:00:00Z"));
    expect(next.dueAt).toEqual(at("2027-03-14T13:00:00Z"));
  });

  it("uses custom intervals", async () => {
    const rule = anchoredRule({ unit: "week", interval: 2 }, at("2027-05-03T06:00:00Z"), 0);
    const next = await nextOccurrence(ctx.db, rule, "Africa/Addis_Ababa", 1, at("2027-05-03T07:00:00Z"));
    expect(next).toEqual({ index: 1, dueAt: at("2027-05-17T06:00:00Z") });
  });

  it("skips past occurrences when completed late", async () => {
    const rule = anchoredRule({ unit: "day", interval: 1 }, at("2027-01-01T06:00:00Z"), 0);
    const next = await nextOccurrence(ctx.db, rule, "UTC", 1, at("2027-01-10T12:00:00Z"));
    expect(next).toEqual({ index: 10, dueAt: at("2027-01-11T06:00:00Z") });
  });

  it("skips past monthly occurrences across years", async () => {
    const rule = anchoredRule({ unit: "month", interval: 3 }, at("2025-01-15T06:00:00Z"), 0);
    const next = await nextOccurrence(ctx.db, rule, "UTC", 1, at("2027-02-01T00:00:00Z"));
    expect(next).toEqual({ index: 9, dueAt: at("2027-04-15T06:00:00Z") });
  });
});

async function createTask(body: Record<string, unknown>) {
  const res = await request(ctx.app).post("/api/tasks").set(auth()).send(body).expect(201);
  return res.body.task;
}

async function complete(id: string) {
  const res = await request(ctx.app).patch(`/api/tasks/${id}`).set(auth()).send({ isCompleted: true }).expect(200);
  return res.body;
}

describe("recurring tasks", () => {
  it("requires a due date", async () => {
    const res = await request(ctx.app)
      .post("/api/tasks")
      .set(auth())
      .send({ title: "Stand-up", recurrence: { unit: "day", interval: 1 } })
      .expect(400);
    expect(res.body.error.message).toMatch(/due date/);
  });

  it("generates the next occurrence on completion with fresh steps and the same tags", async () => {
    const due = new Date(Date.now() + 2 * DAY);
    const task = await createTask({
      title: "Weekly review",
      dueAt: due.toISOString(),
      recurrence: { unit: "week", interval: 1 },
      tags: ["review"],
      subtasks: ["Collect notes", "Plan next week"],
    });
    expect(task.recurrence).toEqual({ unit: "week", interval: 1 });
    expect(task.seriesId).toBe(task.id);

    await request(ctx.app)
      .patch(`/api/tasks/${task.id}/subtasks/${task.subtasks[0].id}`)
      .set(auth())
      .send({ isCompleted: true })
      .expect(200);

    const { task: done, nextOccurrence: next } = await complete(task.id);
    expect(done.isCompleted).toBe(true);
    expect(next.seriesId).toBe(task.id);
    expect(next.occurrenceIndex).toBe(1);
    expect(new Date(next.dueAt).getTime()).toBe(due.getTime() + 7 * DAY);
    expect(next.isCompleted).toBe(false);
    expect(next.tags).toEqual(["review"]);
    expect(next.recurrence).toEqual({ unit: "week", interval: 1 });
    expect(next.subtasks.map((s: { title: string; isCompleted: boolean }) => [s.title, s.isCompleted])).toEqual([
      ["Collect notes", false],
      ["Plan next week", false],
    ]);
  });

  const reopen = (id: string) =>
    request(ctx.app).patch(`/api/tasks/${id}`).set(auth()).send({ isCompleted: false }).expect(200);
  const seriesSize = async (seriesId: string) =>
    (await ctx.db.query("SELECT count(*)::int AS n FROM tasks WHERE series_id = $1", [seriesId])).rows[0].n;

  it("removes the untouched next occurrence when a completion is undone", async () => {
    const task = await createTask({
      title: "Water plants",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "day", interval: 3 },
    });
    const first = (await complete(task.id)).nextOccurrence;
    await reopen(task.id);
    expect(await seriesSize(task.id)).toBe(1);
    await request(ctx.app).get(`/api/tasks/${first.id}`).set(auth()).expect(404);

    const again = (await complete(task.id)).nextOccurrence;
    expect(again.occurrenceIndex).toBe(1);
    expect(await seriesSize(task.id)).toBe(2);
  });

  it("keeps an edited next occurrence when a completion is undone, and does not duplicate it", async () => {
    const task = await createTask({
      title: "Water plants",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "day", interval: 3 },
    });
    const next = (await complete(task.id)).nextOccurrence;
    await request(ctx.app).post(`/api/tasks/${next.id}/subtasks`).set(auth()).send({ title: "Fill can" }).expect(201);
    await reopen(task.id);
    await request(ctx.app).get(`/api/tasks/${next.id}`).set(auth()).expect(200);
    expect((await complete(task.id)).nextOccurrence).toBeNull();
    expect(await seriesSize(task.id)).toBe(2);
  });

  it("stops the whole series when repeating is turned off on an earlier occurrence", async () => {
    const task = await createTask({
      title: "Pay rent",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "month", interval: 1 },
    });
    const next = (await complete(task.id)).nextOccurrence;
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ recurrence: null }).expect(200);
    const later = (await request(ctx.app).get(`/api/tasks/${next.id}`).set(auth()).expect(200)).body.task;
    expect(later.recurrence).toBeNull();
    expect((await complete(next.id)).nextOccurrence).toBeNull();
  });

  it("carries a changed rule to the generated occurrence", async () => {
    const task = await createTask({
      title: "Review notes",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "week", interval: 1 },
    });
    const next = (await complete(task.id)).nextOccurrence;
    await request(ctx.app)
      .patch(`/api/tasks/${task.id}`)
      .set(auth())
      .send({ recurrence: { unit: "week", interval: 2 } })
      .expect(200);
    const following = (await complete(next.id)).nextOccurrence;
    expect(new Date(following.dueAt).getTime()).toBe(new Date(next.dueAt).getTime() + 14 * DAY);
  });

  it("keeps a pinned priority without asking the AI service", async () => {
    const task = await createTask({
      title: "Standup notes",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "day", interval: 1 },
      priorityScore: 42,
    });
    const calls = ctx.ai.priorityCalls;
    const next = (await complete(task.id)).nextOccurrence;
    expect(next.priorityScore).toBe(42);
    expect(next.priorityOverridden).toBe(true);
    expect(ctx.ai.priorityCalls).toBe(calls);
  });

  it("schedules the next occurrence in the future when an overdue task is completed", async () => {
    const task = await createTask({
      title: "Journal",
      dueAt: new Date(Date.now() - 5 * DAY + 60 * 60 * 1000).toISOString(),
      recurrence: { unit: "day", interval: 1 },
    });
    const { nextOccurrence: next } = await complete(task.id);
    expect(next.occurrenceIndex).toBe(5);
    expect(new Date(next.dueAt).getTime()).toBe(new Date(task.dueAt).getTime() + 5 * DAY);
  });

  it("re-anchors the series when the due date is moved", async () => {
    const due = new Date(Date.now() + DAY);
    const task = await createTask({ title: "Gym", dueAt: due.toISOString(), recurrence: { unit: "week", interval: 1 } });
    const moved = new Date(due.getTime() + DAY);
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ dueAt: moved.toISOString() }).expect(200);
    const { nextOccurrence: next } = await complete(task.id);
    expect(new Date(next.dueAt).getTime()).toBe(moved.getTime() + 7 * DAY);
  });

  it("refuses to clear the due date of a repeating task until the repeat is removed", async () => {
    const task = await createTask({
      title: "Pay rent",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "month", interval: 1 },
    });
    await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ dueAt: null }).expect(400);
    const res = await request(ctx.app)
      .patch(`/api/tasks/${task.id}`)
      .set(auth())
      .send({ recurrence: null, dueAt: null })
      .expect(200);
    expect(res.body.task.recurrence).toBeNull();
    expect((await complete(task.id)).nextOccurrence).toBeNull();
  });

  it("can make an existing task repeat", async () => {
    const task = await createTask({ title: "Backup laptop", dueAt: new Date(Date.now() + DAY).toISOString() });
    expect(task.seriesId).toBeNull();
    const res = await request(ctx.app)
      .patch(`/api/tasks/${task.id}`)
      .set(auth())
      .send({ recurrence: { unit: "month", interval: 1 } })
      .expect(200);
    expect(res.body.task.seriesId).toBe(task.id);
    expect((await complete(task.id)).nextOccurrence.occurrenceIndex).toBe(1);
  });

  it("starts a separate series when a repeating task is duplicated", async () => {
    const task = await createTask({
      title: "Standup",
      dueAt: new Date(Date.now() + DAY).toISOString(),
      recurrence: { unit: "day", interval: 1 },
      subtasks: ["Yesterday", "Today"],
    });
    const copy = (await request(ctx.app).post(`/api/tasks/${task.id}/duplicate`).set(auth()).expect(201)).body.task;
    expect(copy.seriesId).toBe(copy.id);
    expect(copy.occurrenceIndex).toBe(0);
    expect(copy.subtasks.map((s: { title: string }) => s.title)).toEqual(["Yesterday", "Today"]);
    expect((await complete(copy.id)).nextOccurrence.seriesId).toBe(copy.id);
  });
});
