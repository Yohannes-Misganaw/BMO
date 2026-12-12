import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;

const auth = () => ({ authorization: `Bearer ${token}` });
type Step = { id: string; title: string; isCompleted: boolean; completedAt: string | null };
const titles = (task: { subtasks: Step[] }) => task.subtasks.map((s) => s.title);

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  token = (await registerUser(ctx.app)).accessToken;
});
afterAll(async () => {
  await ctx.db.end();
});

async function createTask(body: Record<string, unknown>) {
  return (await request(ctx.app).post("/api/tasks").set(auth()).send(body).expect(201)).body.task;
}

describe("subtasks", () => {
  it("creates a task with ordered steps", async () => {
    const task = await createTask({ title: "Thesis chapter", subtasks: ["Outline", "Draft", "Edit"] });
    expect(titles(task)).toEqual(["Outline", "Draft", "Edit"]);
    expect(task.subtasks.every((s: Step) => !s.isCompleted)).toBe(true);
  });

  it("adds, completes, renames and deletes steps", async () => {
    const task = await createTask({ title: "Move house", subtasks: ["Pack"] });

    const added = await request(ctx.app).post(`/api/tasks/${task.id}/subtasks`).set(auth()).send({ title: "Clean" }).expect(201);
    expect(titles(added.body.task)).toEqual(["Pack", "Clean"]);
    const [pack, clean] = added.body.task.subtasks as Step[];

    const done = await request(ctx.app)
      .patch(`/api/tasks/${task.id}/subtasks/${pack!.id}`)
      .set(auth())
      .send({ isCompleted: true })
      .expect(200);
    const packed = done.body.task.subtasks.find((s: Step) => s.id === pack!.id);
    expect(packed.isCompleted).toBe(true);
    expect(packed.completedAt).not.toBeNull();

    const renamed = await request(ctx.app)
      .patch(`/api/tasks/${task.id}/subtasks/${pack!.id}`)
      .set(auth())
      .send({ title: "Pack boxes" })
      .expect(200);
    const after = renamed.body.task.subtasks.find((s: Step) => s.id === pack!.id);
    expect(after.title).toBe("Pack boxes");
    expect(after.completedAt).toBe(packed.completedAt);

    const reopened = await request(ctx.app)
      .patch(`/api/tasks/${task.id}/subtasks/${pack!.id}`)
      .set(auth())
      .send({ isCompleted: false })
      .expect(200);
    expect(reopened.body.task.subtasks[0].completedAt).toBeNull();

    const removed = await request(ctx.app).delete(`/api/tasks/${task.id}/subtasks/${clean!.id}`).set(auth()).expect(200);
    expect(titles(removed.body.task)).toEqual(["Pack boxes"]);
  });

  it("reorders steps and rejects an incomplete ordering", async () => {
    const task = await createTask({ title: "Trip", subtasks: ["Book", "Pack", "Go"] });
    const [book, pack, go] = task.subtasks as Step[];
    const res = await request(ctx.app)
      .put(`/api/tasks/${task.id}/subtasks/order`)
      .set(auth())
      .send({ ids: [go!.id, book!.id, pack!.id] })
      .expect(200);
    expect(titles(res.body.task)).toEqual(["Go", "Book", "Pack"]);

    await request(ctx.app)
      .put(`/api/tasks/${task.id}/subtasks/order`)
      .set(auth())
      .send({ ids: [go!.id, book!.id] })
      .expect(400);
    await request(ctx.app)
      .put(`/api/tasks/${task.id}/subtasks/order`)
      .set(auth())
      .send({ ids: [go!.id, go!.id, book!.id] })
      .expect(400);
  });

  it("bumps the parent task's updated time", async () => {
    const task = await createTask({ title: "Report" });
    await new Promise((r) => setTimeout(r, 20));
    const res = await request(ctx.app).post(`/api/tasks/${task.id}/subtasks`).set(auth()).send({ title: "Intro" }).expect(201);
    expect(new Date(res.body.task.updatedAt).getTime()).toBeGreaterThan(new Date(task.updatedAt).getTime());
  });

  it("limits a task to 100 steps", async () => {
    const task = await createTask({ title: "Big", subtasks: Array.from({ length: 100 }, (_, i) => `Step ${i + 1}`) });
    expect(task.subtasks).toHaveLength(100);
    await request(ctx.app).post(`/api/tasks/${task.id}/subtasks`).set(auth()).send({ title: "One more" }).expect(400);
  });

  it("hides other users' tasks and steps", async () => {
    const task = await createTask({ title: "Mine", subtasks: ["Secret"] });
    const other = (await registerUser(ctx.app)).accessToken;
    const as = { authorization: `Bearer ${other}` };
    await request(ctx.app).post(`/api/tasks/${task.id}/subtasks`).set(as).send({ title: "x" }).expect(404);
    await request(ctx.app)
      .patch(`/api/tasks/${task.id}/subtasks/${task.subtasks[0].id}`)
      .set(as)
      .send({ isCompleted: true })
      .expect(404);
    await request(ctx.app).delete(`/api/tasks/${task.id}/subtasks/${task.subtasks[0].id}`).set(as).expect(404);
  });

  it("returns 404 for a step that belongs to a different task", async () => {
    const a = await createTask({ title: "A", subtasks: ["a1"] });
    const b = await createTask({ title: "B" });
    await request(ctx.app)
      .patch(`/api/tasks/${b.id}/subtasks/${a.subtasks[0].id}`)
      .set(auth())
      .send({ isCompleted: true })
      .expect(404);
  });
});
