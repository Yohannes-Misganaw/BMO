import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, createQuota } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { AiTaskQueue } from "../src/modules/ai/task-queue.js";
import type { SyncResponse } from "../src/modules/sync/service.js";
import { TaskService } from "../src/modules/tasks/service.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;
let queue: AiTaskQueue;

beforeAll(async () => {
  ctx = await setup();
  queue = new AiTaskQueue(ctx.db, new TaskService(ctx.db, ctx.ai), createQuota(ctx.db, loadConfig()));
});
afterAll(() => ctx.db.end());
beforeEach(async () => {
  await resetDb(ctx.db);
  ctx.ai.available = true;
  token = (await registerUser(ctx.app)).accessToken;
});

type Edit = Record<string, unknown> & { type: string; taskId: string };

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

class Device {
  readonly clientId = randomUUID();
  cursor: string | null = null;

  constructor(private readonly accessToken = token) {}

  async send(changes: Edit[] = [], sentAt = new Date().toISOString()): Promise<SyncResponse> {
    const res = await request(ctx.app)
      .post("/api/sync")
      .set("authorization", `Bearer ${this.accessToken}`)
      .send({
        clientId: this.clientId,
        sentAt,
        cursor: this.cursor,
        changes: changes.map((c) => ({ id: randomUUID(), at: sentAt, ...c })),
      })
      .expect(200);
    const body = res.body as SyncResponse;
    this.cursor = body.cursor;
    return body;
  }
}

async function shared(fields: Record<string, unknown> = {}) {
  const a = new Device();
  const b = new Device();
  const taskId = randomUUID();
  const created = await a.send([
    { type: "task.create", taskId, at: minutesAgo(60), fields: { title: "Report", ...fields } },
  ]);
  await b.send();
  return { a, b, taskId, task: created.tasks[0]! };
}

const only = (body: SyncResponse) => body.tasks[0]!;

describe("pushing offline work", () => {
  it("creates tasks with the ids and times made on the device, once even when the request is repeated", async () => {
    const device = new Device();
    const taskId = randomUUID();
    const stepIds = [randomUUID(), randomUUID()];
    const change = {
      id: randomUUID(),
      type: "task.create",
      taskId,
      at: minutesAgo(90),
      fields: { title: "Read chapter 4", tags: ["reading"], importance: 4 },
      steps: stepIds.map((id, i) => ({ id, title: `Part ${i + 1}` })),
    };
    const first = await device.send([change]);
    expect(first.results).toEqual([{ id: change.id, status: "applied" }]);
    const task = only(first);
    expect(task).toMatchObject({ id: taskId, tags: ["reading"], importance: 4, priorityScore: 91 });
    expect(task.subtasks.map((s) => s.id)).toEqual(stepIds);
    expect(Math.abs(new Date(task.createdAt).getTime() - new Date(change.at).getTime())).toBeLessThan(5000);

    device.cursor = null;
    const again = await device.send([change, { ...change, id: randomUUID() }]);
    expect(again.results.map((r) => r.status)).toEqual(["applied", "applied"]);
    expect(again.tasks).toHaveLength(1);
  });

  it("records when a task was really finished and plans the next repetition", async () => {
    const { a, taskId } = await shared({
      dueAt: new Date(Date.now() + 3_600_000).toISOString(),
      recurrence: { unit: "day", interval: 1 },
    });
    const at = minutesAgo(30);
    const body = await a.send([{ type: "task.update", taskId, at, fields: { isCompleted: true } }]);
    expect(body.tasks).toHaveLength(2);
    const done = body.tasks.find((t) => t.id === taskId)!;
    expect(Math.abs(new Date(done.completedAt!).getTime() - new Date(at).getTime())).toBeLessThan(5000);
    expect(body.tasks.find((t) => t.id !== taskId)).toMatchObject({ occurrenceIndex: 1, isCompleted: false });
  });

  it("applies step changes made offline", async () => {
    const { a, taskId } = await shared();
    const [one, two] = [randomUUID(), randomUUID()];
    const body = await a.send([
      { type: "step.add", taskId, stepId: one, title: "One" },
      { type: "step.add", taskId, stepId: two, title: "Two" },
      { type: "steps.order", taskId, ids: [two, one] },
      { type: "step.update", taskId, stepId: one, fields: { isCompleted: true, title: "One!" } },
    ]);
    expect(only(body).subtasks.map((s) => [s.title, s.isCompleted])).toEqual([
      ["Two", false],
      ["One!", true],
    ]);
    expect(only(await a.send([{ type: "step.delete", taskId, stepId: two }])).subtasks).toHaveLength(1);
  });

  it("rejects one bad change without holding back the others", async () => {
    const device = new Device();
    const taskId = randomUUID();
    const body = await device.send([
      { type: "task.create", taskId: randomUUID(), fields: { title: "" } },
      { type: "nonsense", taskId: "not-an-id" },
      { type: "task.update", taskId: randomUUID(), fields: { title: "Unknown" } },
      { type: "task.create", taskId, fields: { title: "Nul \u0000 byte" } },
      { type: "task.create", taskId, fields: { title: "Fine" } },
    ]);
    expect(body.results.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected", "rejected", "applied"]);
    expect(body.tasks.map((t) => t.title)).toEqual(["Fine"]);
  });

  it("does not touch another account's tasks", async () => {
    const { taskId } = await shared();
    const stranger = new Device((await registerUser(ctx.app)).accessToken);
    const body = await stranger.send([
      { type: "task.update", taskId, fields: { title: "Mine now" } },
      { type: "task.delete", taskId },
      { type: "task.create", taskId, fields: { title: "Mine now" } },
      { type: "step.add", taskId, stepId: randomUUID(), title: "Mine now" },
    ]);
    expect(body.results.map((r) => r.status)).toEqual(["rejected", "applied", "rejected", "rejected"]);
    expect(body.tasks).toEqual([]);
    expect(only(await new Device().send()).title).toBe("Report");
  });
});

describe("merging edits from two devices", () => {
  it("keeps edits to different fields from both", async () => {
    const { a, b, taskId } = await shared();
    await a.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "Final report" } }]);
    const body = await b.send([{ type: "task.update", taskId, at: minutesAgo(10), fields: { importance: 5 } }]);
    expect(body.results[0]!.overwritten).toEqual([]);
    expect(only(body)).toMatchObject({ title: "Final report", importance: 5 });
  });

  it("lets the later edit win whichever arrives first, and says what was overwritten", async () => {
    const { a, b, taskId } = await shared();
    await a.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "Later", importance: 5 } }]);
    const late = await b.send([{ type: "task.update", taskId, at: minutesAgo(10), fields: { title: "Earlier" } }]);
    expect(only(late).title).toBe("Later");
    expect(late.results[0]).toMatchObject({
      title: "Later",
      overwritten: [{ field: "title", winner: "other-device", kept: "Later", lost: "Earlier" }],
    });

    const second = await shared();
    await second.a.send([{ type: "task.update", taskId: second.taskId, at: minutesAgo(10), fields: { title: "Earlier" } }]);
    const early = await second.b.send([
      { type: "task.update", taskId: second.taskId, at: minutesAgo(5), fields: { title: "Later" } },
    ]);
    expect(early.tasks.find((t) => t.id === second.taskId)!.title).toBe("Later");
    expect(early.results[0]!.overwritten).toEqual([
      { field: "title", winner: "this-device", kept: "Later", lost: "Earlier" },
    ]);
  });

  it("reports nothing when the device had seen the value or both chose the same", async () => {
    const { a, b, taskId } = await shared({ tags: ["x"] });
    await a.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "New", tags: ["Home", "work"] } }]);
    const seen = only(await b.send()).fieldTimes;
    const body = await b.send([
      { type: "task.update", taskId, at: minutesAgo(9), seen, fields: { title: "Newer" } },
      { type: "task.update", taskId, at: minutesAgo(9), fields: { tags: ["WORK", "home"] } },
    ]);
    expect(body.results.map((r) => r.overwritten)).toEqual([[], []]);
    expect(only(body).title).toBe("Newer");
  });

  it("keeps a device's own edits in order even when its clock moves back", async () => {
    const { a, taskId } = await shared();
    await a.send([{ type: "task.update", taskId, fields: { title: "First" } }]);
    const body = await a.send([{ type: "task.update", taskId, at: minutesAgo(20), fields: { title: "Second" } }]);
    expect(only(body).title).toBe("Second");
    expect(body.results[0]!.overwritten).toEqual([]);
  });

  it("corrects a device clock that is wrong", async () => {
    const { a, b, taskId } = await shared();
    const hour = 3_600_000;
    const fast = (ago: number) => new Date(Date.now() + 5 * hour - ago).toISOString();
    await a.send([{ type: "task.update", taskId, at: fast(600_000), fields: { title: "Ten minutes ago" } }], fast(0));
    const body = await b.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "Five minutes ago" } }]);
    expect(only(body).title).toBe("Five minutes ago");
  });

  it("treats edits outside sync as edits too, but not automatic scoring", async () => {
    const { b, taskId } = await shared();
    await request(ctx.app).patch(`/api/tasks/${taskId}`).set("authorization", `Bearer ${token}`).send({ importance: 1 });
    await ctx.db.query("UPDATE tasks SET priority_score = 12, scored_at = now() WHERE task_id = $1", [taskId]);
    const body = await b.send([
      { type: "task.update", taskId, at: minutesAgo(3), fields: { importance: 5, priorityScore: 60 } },
    ]);
    expect(body.results[0]!.overwritten!.map((o) => o.field)).toEqual(["importance"]);
    expect(only(body)).toMatchObject({ importance: 1, priorityScore: 60, priorityOverridden: true });
  });

  it("keeps a task that was edited elsewhere after this device deleted it", async () => {
    const { a, b, taskId } = await shared();
    await a.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "Still needed" } }]);
    const body = await b.send([{ type: "task.delete", taskId, at: minutesAgo(10) }]);
    expect(body.results[0]).toMatchObject({ status: "kept", title: "Still needed" });
    expect(only(body).id).toBe(taskId);
    const seen = only(body).fieldTimes;
    const gone = await b.send([{ type: "task.delete", taskId, at: minutesAgo(10), seen }]);
    expect(gone.results[0]!.status).toBe("applied");
    expect(gone.deleted).toEqual([taskId]);
  });

  it("keeps a step, or its task, when the step was edited elsewhere after the deletion", async () => {
    const { a, b, taskId } = await shared();
    const stepId = randomUUID();
    await a.send([{ type: "step.add", taskId, stepId, at: minutesAgo(50), title: "Outline" }]);
    await b.send([{ type: "step.update", taskId, stepId, at: minutesAgo(10), fields: { isCompleted: true } }]);
    const kept = await a.send([
      { type: "step.delete", taskId, stepId, at: minutesAgo(20) },
      { type: "task.delete", taskId, at: minutesAgo(20) },
    ]);
    expect(kept.results).toMatchObject([
      { status: "kept", title: "Outline" },
      { status: "kept", title: "Report" },
    ]);
    expect(only(kept).subtasks).toMatchObject([{ title: "Outline", isCompleted: true }]);
    const gone = await a.send([
      { type: "step.delete", taskId, stepId, at: minutesAgo(5) },
      { type: "task.delete", taskId, at: minutesAgo(5) },
    ]);
    expect(gone.results).toMatchObject([{ status: "applied" }, { status: "applied" }]);
    expect(gone.deleted).toEqual([taskId]);
  });

  it("tells a device when it edited a task that was deleted elsewhere", async () => {
    const { a, b, taskId } = await shared();
    await a.send([{ type: "task.delete", taskId }]);
    const body = await b.send([{ type: "task.update", taskId, fields: { title: "Too late" } }]);
    expect(body.results[0]).toMatchObject({ status: "gone", title: "Report" });
    expect(body).toMatchObject({ deleted: [taskId], tasks: [] });
  });

  it("falls back when the chosen category no longer exists", async () => {
    const { a, taskId, task } = await shared();
    const missing = randomUUID();
    const body = await a.send([
      { type: "task.update", taskId, fields: { categoryId: missing, title: "Kept" } },
      { type: "task.create", taskId: randomUUID(), fields: { title: "New", categoryId: missing } },
    ]);
    expect(body.results.map((r) => r.overwritten!.map((o) => o.lost))).toEqual([[missing], [missing]]);
    expect(body.tasks.map((t) => [t.title, t.categoryId])).toEqual([
      ["Kept", task.categoryId],
      ["New", task.categoryId],
    ]);
  });

  it("answers a resent edit as before, even when another device has edited since", async () => {
    const { a, b, taskId } = await shared();
    const edit = { id: randomUUID(), type: "task.update", taskId, at: minutesAgo(10), fields: { title: "From A" } };
    const first = await a.send([edit]);
    await b.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "From B" } }]);
    const again = await a.send([edit]);
    expect(again.results).toEqual(first.results);
    expect(only(again).title).toBe("From B");
  });

  it("does not bring back a deleted task when its creation arrives again", async () => {
    const { a, b, taskId } = await shared();
    await b.send([{ type: "task.delete", taskId }]);
    const body = await a.send([{ type: "task.create", taskId, fields: { title: "Report" } }]);
    expect(body.results[0]!.status).toBe("applied");
    expect(body.tasks).toEqual([]);
    expect(body.deleted).toContain(taskId);
  });

  it("keeps the later order of steps and tells the other device", async () => {
    const { a, b, taskId } = await shared();
    const [one, two] = [randomUUID(), randomUUID()];
    await a.send([
      { type: "step.add", taskId, stepId: one, title: "One" },
      { type: "step.add", taskId, stepId: two, title: "Two" },
      { type: "steps.order", taskId, ids: [two, one], at: minutesAgo(2) },
    ]);
    const body = await b.send([{ type: "steps.order", taskId, ids: [one, two], at: minutesAgo(8) }]);
    expect(only(body).subtasks.map((s) => s.title)).toEqual(["Two", "One"]);
    expect(body.results[0]!.overwritten).toMatchObject([{ field: "stepOrder", winner: "other-device" }]);
  });

  it("counts step changes made outside sync as edits too", async () => {
    const { a, taskId } = await shared();
    const [one, two] = [randomUUID(), randomUUID()];
    await a.send([one, two].map((stepId, n) => ({ type: "step.add", taskId, stepId, title: `Step ${n}` })));
    const auth = { authorization: `Bearer ${token}` };
    await request(ctx.app).patch(`/api/tasks/${taskId}/subtasks/${one}`).set(auth).send({ title: "Newer" }).expect(200);
    await request(ctx.app).put(`/api/tasks/${taskId}/subtasks/order`).set(auth).send({ ids: [two, one] }).expect(200);
    const body = await a.send([
      { type: "step.update", taskId, stepId: one, at: minutesAgo(5), fields: { title: "Older", isCompleted: true } },
      { type: "steps.order", taskId, at: minutesAgo(5), ids: [one, two] },
    ]);
    expect(only(body).subtasks.map((s) => [s.title, s.isCompleted])).toEqual([["Step 1", false], ["Newer", true]]);
    expect(body.results.flatMap((r) => r.overwritten)).toMatchObject([
      { field: "step", kept: { title: "Newer", isCompleted: true }, lost: { title: "Older", isCompleted: true } },
      { field: "stepOrder" },
    ]);
  });

  it("applies a change once when the same request arrives twice at the same time", async () => {
    const { a, b, taskId } = await shared();
    await b.send([{ type: "task.update", taskId, at: minutesAgo(5), fields: { title: "Theirs" } }]);
    const change = { id: randomUUID(), type: "task.update", taskId, at: minutesAgo(1), fields: { title: "Mine" } };
    const answers = await Promise.all([a.send([change]), a.send([change]), a.send([change])]);
    for (const { results } of answers) {
      expect(results).toMatchObject([{ status: "applied", title: "Mine", overwritten: [{ field: "title", winner: "this-device" }] }]);
    }
  });

  it("applies a change once when the same request reaches two copies of the server", async () => {
    const taskId = randomUUID();
    const body = {
      clientId: randomUUID(),
      sentAt: new Date().toISOString(),
      cursor: null,
      changes: [
        { id: randomUUID(), at: minutesAgo(2), type: "task.create", taskId, fields: { title: "Once" } },
        { id: randomUUID(), at: minutesAgo(1), type: "step.add", taskId, stepId: randomUUID(), title: "Step" },
      ],
    };
    const copies = [ctx.app, createApp({ config: loadConfig(), db: ctx.db, ai: ctx.ai, mailer: ctx.mailer })];
    const send = (app: Express) => request(app).post("/api/sync").set("authorization", `Bearer ${token}`).send(body);
    for (const { body: answer } of await Promise.all([...copies, ...copies, ...copies].map(send))) {
      expect(answer.results).toMatchObject([{ status: "applied" }, { status: "applied" }]);
      expect(answer.tasks[0].subtasks).toHaveLength(1);
    }
  });

  it("keeps working after the database drops every idle connection", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const change = (title: string) => ({
      clientId: randomUUID(),
      sentAt: new Date().toISOString(),
      cursor: null,
      changes: [{ id: randomUUID(), at: minutesAgo(1), type: "task.create", taskId: randomUUID(), fields: { title } }],
    });
    const send = (title: string) =>
      request(ctx.app).post("/api/sync").set("authorization", `Bearer ${token}`).send(change(title)).expect(200);
    await send("Before");
    const { rowCount } = await ctx.db.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid() AND state = 'idle'`,
    );
    expect(rowCount).toBeGreaterThan(0);
    await vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(rowCount!));
    const { body } = await send("After");
    expect(body.results).toMatchObject([{ status: "applied" }]);
    logged.mockRestore();
  });

  it("still queues the AI request when creating the task was interrupted before that", async () => {
    const device = new Device();
    const taskId = randomUUID();
    const change = { type: "task.create", taskId, fields: { title: "call mum" }, interpret: "call mum tomorrow" };
    await device.send([change]);
    await ctx.db.query("DELETE FROM ai_task_queue");
    expect(only(await device.send([change])).aiPending).toBe(true);
  });

  it("reports a step that was ticked differently elsewhere", async () => {
    const { a, b, taskId } = await shared();
    const stepId = randomUUID();
    await a.send([
      { type: "step.add", taskId, stepId, title: "One" },
      { type: "step.update", taskId, stepId, fields: { isCompleted: true }, at: minutesAgo(2) },
    ]);
    const body = await b.send([{ type: "step.update", taskId, stepId, fields: { isCompleted: false }, at: minutesAgo(8) }]);
    expect(only(body).subtasks[0]!.isCompleted).toBe(true);
    expect(body.results[0]!.overwritten).toHaveLength(1);
  });
});

describe("pulling changes", () => {
  it("sends everything first, then only what changed", async () => {
    const { a, b, taskId } = await shared();
    await vi.waitFor(async () => expect((await b.send()).tasks).toEqual([]), { timeout: 5000 });
    await a.send([{ type: "task.update", taskId, fields: { title: "Changed" } }]);
    const body = await b.send();
    expect(body).toMatchObject({ reset: false, hasMore: false, deleted: [] });
    expect(only(body).title).toBe("Changed");
    expect(body.categories.length).toBeGreaterThan(0);
    const fresh = await new Device().send();
    expect(fresh).toMatchObject({ reset: true, deleted: [] });
    expect(fresh.tasks).toHaveLength(1);
  });

  it("does not miss a change that was still being saved during an earlier pull", async () => {
    const { b, taskId } = await shared();
    const slow = await ctx.db.connect();
    try {
      await slow.query("BEGIN");
      await slow.query("UPDATE tasks SET title = 'Slow save' WHERE task_id = $1", [taskId]);
      await request(ctx.app).post("/api/tasks").set("authorization", `Bearer ${token}`).send({ title: "Quick save" });
      const titles = (await b.send()).tasks.map((t) => t.title);
      expect(titles).toContain("Quick save");
      expect(titles).not.toContain("Slow save");
      await slow.query("COMMIT");
    } finally {
      slow.release();
    }
    expect((await b.send()).tasks.map((t) => t.title)).toContain("Slow save");
  });

  it("starts over when its position is from another database", async () => {
    const { b } = await shared();
    b.cursor = "9000000000000000000";
    const body = await b.send();
    expect(body.reset).toBe(true);
    expect(body.tasks).toHaveLength(1);
    b.cursor = "garbage";
    expect((await b.send()).reset).toBe(true);
  });

  it("delivers a large account in pages without losing or repeating tasks", async () => {
    const { userId, accessToken } = await registerUser(ctx.app);
    await ctx.db.query(
      `INSERT INTO tasks (user_id, category_id, title)
       SELECT $1, (SELECT category_id FROM categories WHERE user_id = $1 LIMIT 1), 'Task ' || n
       FROM generate_series(1, 2300) n`,
      [userId],
    );
    const device = new Device(accessToken);
    const ids: string[] = [];
    let pages = 0;
    for (let more = true; more; pages += 1) {
      const body = await device.send();
      ids.push(...body.tasks.map((t) => t.id));
      more = body.hasMore;
    }
    expect(pages).toBe(3);
    expect(ids).toHaveLength(2300);
    expect(new Set(ids).size).toBe(2300);
    await vi.waitFor(async () => expect((await device.send()).tasks).toEqual([]), { timeout: 5000 });
  });

  it("removes nothing and fails nothing when an account with tasks is deleted", async () => {
    const { userId, accessToken } = await registerUser(ctx.app);
    await new Device(accessToken).send([{ type: "task.create", taskId: randomUUID(), fields: { title: "x" } }]);
    await ctx.db.query("DELETE FROM users WHERE user_id = $1", [userId]);
    expect((await ctx.db.query("SELECT 1 FROM deleted_tasks")).rowCount).toBe(0);
  });
});

describe("AI requests made offline", () => {
  const capture = (taskId: string, at: string): Edit => ({
    type: "task.create",
    taskId,
    at,
    fields: { title: "assignment friday" },
    interpret: "assignment friday",
  });
  const retryNow = () => ctx.db.query("UPDATE ai_task_queue SET next_attempt_at = now()");

  it("fills in the details later, without touching what the user set meanwhile", async () => {
    const device = new Device();
    const taskId = randomUUID();
    const body = await device.send([
      capture(taskId, minutesAgo(30)),
      { type: "task.update", taskId, at: minutesAgo(20), fields: { importance: 1 } },
    ]);
    expect(only(body)).toMatchObject({ title: "assignment friday", aiPending: true });
    expect(await queue.run(10)).toBe(1);
    const filled = only(await device.send());
    expect(filled).toMatchObject({
      title: ctx.ai.parsed.title,
      dueAt: ctx.ai.parsed.dueAt,
      categoryName: "Academic",
      tags: ["dsa"],
      importance: 1,
      aiPending: false,
    });
  });

  it("lets an edit made before the details arrived win without a conflict notice", async () => {
    const { b } = await shared();
    const taskId = randomUUID();
    await new Device().send([capture(taskId, minutesAgo(30))]);
    await b.send();
    await queue.run(10);
    const body = await b.send([{ type: "task.update", taskId, at: minutesAgo(1), fields: { title: "My wording" } }]);
    expect(body.results[0]!.overwritten).toEqual([]);
    expect(body.tasks.find((t) => t.id === taskId)!.title).toBe("My wording");
  });

  it("keeps trying while the AI service is down and does not use up the quota", async () => {
    const device = new Device();
    const taskId = randomUUID();
    ctx.ai.available = false;
    await device.send([capture(taskId, minutesAgo(1))]);
    for (let n = 0; n < 7; n += 1) {
      await retryNow();
      expect(await queue.run(10)).toBe(0);
    }
    expect(await queue.run(10)).toBe(0);
    expect((await ctx.db.query("SELECT 1 FROM ai_usage_log")).rowCount).toBe(0);
    ctx.ai.available = true;
    await retryNow();
    expect(await queue.run(10)).toBe(1);
    expect(only(await device.send()).title).toBe(ctx.ai.parsed.title);
  });

  it("chooses only the category when asked to", async () => {
    const { a, taskId } = await shared({ importance: 2 });
    await a.send([{ type: "task.evaluate", taskId, scope: "category" }]);
    await queue.run(10);
    expect(only(await a.send())).toMatchObject({ categoryName: "Academic", importance: 2, categoryOverridden: false });
  });

  it("does not let a late answer replace a newer one", async () => {
    const { a, taskId } = await shared({ importance: 2 });
    await a.send([{ type: "task.evaluate", taskId, at: minutesAgo(1) }]);
    await queue.run(10);
    await a.send([{ type: "task.update", taskId, at: minutesAgo(30), fields: { description: "Older" } }]);
    await ctx.db.query("UPDATE tasks SET category_id = (SELECT category_id FROM categories WHERE user_id = tasks.user_id AND name = 'Work')");
    await ctx.db.query("UPDATE tasks SET field_times = jsonb_set(field_times, '{categoryId}', field_times->'importance')");
    await a.send([{ type: "task.evaluate", taskId, at: minutesAgo(20), scope: "category" }]);
    expect(await queue.run(10)).toBe(1);
    expect(only(await a.send())).toMatchObject({ categoryName: "Work", aiPending: false });
  });

  it("re-evaluates an edited task", async () => {
    const { a, taskId } = await shared();
    await a.send([
      { type: "task.update", taskId, at: minutesAgo(2), fields: { title: "Exam" } },
      { type: "task.evaluate", taskId, at: minutesAgo(1) },
    ]);
    await queue.run(10);
    expect(only(await a.send())).toMatchObject({ title: "Exam", importance: 5, categoryName: "Academic", aiPending: false });
    expect(ctx.ai.evaluateCalls.at(-1)!.title).toBe("Exam");
  });
});

it("synchronizes 100 changed tasks well within ten seconds", async () => {
  const device = new Device();
  const ids = Array.from({ length: 100 }, () => randomUUID());
  await device.send(ids.map((taskId, n) => ({ type: "task.create", taskId, fields: { title: `Task ${n}` } })));
  const started = performance.now();
  const body = await device.send(ids.map((taskId) => ({ type: "task.update", taskId, fields: { importance: 5 } })));
  expect(performance.now() - started).toBeLessThan(10_000);
  expect(body.tasks.filter((t) => t.importance === 5)).toHaveLength(100);
});
