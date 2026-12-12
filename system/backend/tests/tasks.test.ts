import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;

const auth = () => ({ authorization: `Bearer ${token}` });

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  ctx.ai.available = true;
  token = (await registerUser(ctx.app)).accessToken;
});
afterAll(async () => {
  await ctx.db.end();
});

async function createTask(body: Record<string, unknown>) {
  const res = await request(ctx.app).post("/api/tasks").set(auth()).send(body).expect(201);
  return res.body.task;
}

describe("tasks", () => {
  it("creates a task in the Personal category by default with an AI priority score", async () => {
    const task = await createTask({ title: "Buy groceries", tags: ["home", "#Home", "errands"] });
    expect(task.categoryName).toBe("Personal");
    expect(task.priorityScore).toBe(77);
    expect(task.priorityOverridden).toBe(false);
    expect(task.tags).toEqual(["errands", "home"]);
  });

  it("falls back to deadline-only priority when the AI service is unavailable", async () => {
    ctx.ai.available = false;
    const overdue = await createTask({ title: "Late", dueAt: new Date(Date.now() - 3600_000).toISOString() });
    const undated = await createTask({ title: "Someday" });
    expect(overdue.priorityScore).toBe(100);
    expect(undated.priorityScore).toBe(20);
  });

  it("keeps a manual priority override until it is explicitly reset", async () => {
    const task = await createTask({ title: "Essay", priorityScore: 10 });
    expect(task.priorityOverridden).toBe(true);
    const callsBefore = ctx.ai.priorityCalls;

    const edited = await request(ctx.app)
      .patch(`/api/tasks/${task.id}`)
      .set(auth())
      .send({ dueAt: new Date(Date.now() + 86400_000).toISOString() })
      .expect(200);
    expect(edited.body.task.priorityScore).toBe(10);
    expect(ctx.ai.priorityCalls).toBe(callsBefore);

    const reset = await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ priorityScore: null }).expect(200);
    expect(reset.body.task.priorityScore).toBe(77);
    expect(reset.body.task.priorityOverridden).toBe(false);
  });

  it("records completion time and clears it when reopened", async () => {
    const task = await createTask({ title: "Lab report" });
    const done = await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ isCompleted: true }).expect(200);
    expect(done.body.task.completedAt).not.toBeNull();
    const reopened = await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ isCompleted: false }).expect(200);
    expect(reopened.body.task.completedAt).toBeNull();
  });

  it("marks the category as overridden when the user changes it", async () => {
    const categories = await request(ctx.app).get("/api/categories").set(auth()).expect(200);
    const work = categories.body.categories.find((c: { name: string }) => c.name === "Work");
    const task = await createTask({ title: "Report" });
    const res = await request(ctx.app).patch(`/api/tasks/${task.id}`).set(auth()).send({ categoryId: work.id }).expect(200);
    expect(res.body.task.categoryName).toBe("Work");
    expect(res.body.task.categoryOverridden).toBe(true);
  });

  it("filters by view, tag, and full-text search, and sorts", async () => {
    const hour = 3600_000;
    await createTask({ title: "Overdue reading", dueAt: new Date(Date.now() - 48 * hour).toISOString(), priorityScore: 90 });
    await createTask({ title: "Physics problem set", dueAt: new Date(Date.now() + 72 * hour).toISOString(), tags: ["physics"], priorityScore: 50 });
    await createTask({ title: "Plan trip", description: "book flights to Bahir Dar", priorityScore: 30 });

    const today = await request(ctx.app).get("/api/tasks?view=today").set(auth()).expect(200);
    expect(today.body.tasks.map((t: { title: string }) => t.title)).toEqual(["Overdue reading"]);

    const upcoming = await request(ctx.app).get("/api/tasks?view=upcoming").set(auth()).expect(200);
    expect(upcoming.body.tasks.map((t: { title: string }) => t.title)).toEqual(["Physics problem set"]);

    const byTag = await request(ctx.app).get("/api/tasks?tag=PHYSICS").set(auth()).expect(200);
    expect(byTag.body.total).toBe(1);

    const search = await request(ctx.app).get("/api/tasks").query({ q: "flights" }).set(auth()).expect(200);
    expect(search.body.tasks.map((t: { title: string }) => t.title)).toEqual(["Plan trip"]);

    const tagSearch = await request(ctx.app).get("/api/tasks").query({ q: "phys" }).set(auth()).expect(200);
    expect(tagSearch.body.tasks.map((t: { title: string }) => t.title)).toEqual(["Physics problem set"]);

    const byTitle = await request(ctx.app).get("/api/tasks?sort=title&order=asc").set(auth()).expect(200);
    expect(byTitle.body.tasks.map((t: { title: string }) => t.title)).toEqual([
      "Overdue reading",
      "Physics problem set",
      "Plan trip",
    ]);

    const byPriority = await request(ctx.app).get("/api/tasks").set(auth()).expect(200);
    expect(byPriority.body.tasks.map((t: { priorityScore: number }) => t.priorityScore)).toEqual([90, 50, 30]);
  });

  it("duplicates a task with its tags", async () => {
    const task = await createTask({ title: "Weekly sync", tags: ["work"] });
    const copy = await request(ctx.app).post(`/api/tasks/${task.id}/duplicate`).set(auth()).expect(201);
    expect(copy.body.task.id).not.toBe(task.id);
    expect(copy.body.task.tags).toEqual(["work"]);
  });

  it("deletes a task and isolates tasks between users", async () => {
    const task = await createTask({ title: "Private" });
    const other = await registerUser(ctx.app);
    await request(ctx.app).get(`/api/tasks/${task.id}`).set("authorization", `Bearer ${other.accessToken}`).expect(404);
    await request(ctx.app).delete(`/api/tasks/${task.id}`).set("authorization", `Bearer ${other.accessToken}`).expect(404);
    await request(ctx.app).delete(`/api/tasks/${task.id}`).set(auth()).expect(204);
    await request(ctx.app).get(`/api/tasks/${task.id}`).set(auth()).expect(404);
  });

  it("rejects a category that belongs to another user", async () => {
    const other = await registerUser(ctx.app);
    const theirs = await request(ctx.app)
      .get("/api/categories")
      .set("authorization", `Bearer ${other.accessToken}`)
      .expect(200);
    await request(ctx.app)
      .post("/api/tasks")
      .set(auth())
      .send({ title: "x", categoryId: theirs.body.categories[0].id })
      .expect(400);
  });

  it("moves tasks to Personal when a custom category is deleted", async () => {
    const created = await request(ctx.app).post("/api/categories").set(auth()).send({ name: "Gym" }).expect(201);
    const task = await createTask({ title: "Leg day", categoryId: created.body.category.id });
    expect(task.categoryName).toBe("Gym");
    await request(ctx.app).delete(`/api/categories/${created.body.category.id}`).set(auth()).expect(204);
    const after = await request(ctx.app).get(`/api/tasks/${task.id}`).set(auth()).expect(200);
    expect(after.body.task.categoryName).toBe("Personal");
  });
});

describe("ai parse", () => {
  it("returns a suggestion mapped to the user's category", async () => {
    const res = await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "submit DSA assignment by friday 5pm" }).expect(200);
    expect(res.body.suggestion.categoryName).toBe("Academic");
    expect(res.body.suggestion.priorityScore).toBe(77);
    expect(res.body.suggestion.estimatedMinutes).toBe(180);
  });

  it("enforces the daily AI quota", async () => {
    for (let i = 0; i < 3; i += 1) {
      await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "task" }).expect(200);
    }
    const res = await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "task" }).expect(429);
    expect(res.body.error.code).toBe("quota_exceeded");
  });

  it("returns 503 and refunds quota when the AI service is down", async () => {
    ctx.ai.available = false;
    for (let i = 0; i < 4; i += 1) {
      await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "task" }).expect(503);
    }
    ctx.ai.available = true;
    await request(ctx.app).post("/api/ai/parse").set(auth()).send({ text: "task" }).expect(200);
  });
});
