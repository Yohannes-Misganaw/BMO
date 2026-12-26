import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;
const auth = () => ({ authorization: `Bearer ${token}` });
const createTask = (body: object) => request(ctx.app).post("/api/tasks").set(auth()).send(body).expect(201);
const exportAs = (format: string) => request(ctx.app).get(`/api/data/export?format=${format}`).set(auth());
const importFile = (format: string, content: string, path = "/api/data/import") =>
  request(ctx.app).post(path).set(auth()).send({ format, content });
const switchUser = async () => {
  token = (await registerUser(ctx.app)).accessToken;
};

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  await switchUser();
});
afterAll(async () => {
  await ctx.db.end();
});

async function seed() {
  const category = await request(ctx.app).post("/api/categories").set(auth()).send({ name: "Health, sport" }).expect(201);
  const repeating = await createTask({
    title: '=SUM(1) "quoted", with comma',
    description: "  Line one\nLine two \n",
    dueAt: "2030-03-01T09:00:00.000Z",
    estimatedMinutes: 45,
    importance: 5,
    categoryId: category.body.category.id,
    tags: ["gym", "health, body", "back\\slash"],
    priorityScore: 88,
    recurrence: { unit: "week", interval: 2 },
    subtasks: ["Warm up", "Run\nthen walk \\n"],
  });
  const steps = repeating.body.task.subtasks as { id: string }[];
  await request(ctx.app).patch(`/api/tasks/${repeating.body.task.id}/subtasks/${steps[0]!.id}`).set(auth()).send({ isCompleted: true }).expect(200);
  const done = await createTask({ title: "'Quoted start" });
  await request(ctx.app).patch(`/api/tasks/${done.body.task.id}`).set(auth()).send({ isCompleted: true }).expect(200);
}

type ExportFile = { tasks: { title: string; subtasks: { completedAt: string | null }[] }[] };

describe("export and import", () => {
  it.each(["json", "csv"])("round-trips every field through %s into another account", async (format) => {
    await seed();
    const original = (await exportAs("json").expect(200)).body as ExportFile;
    const file = await exportAs(format).expect(200);
    expect(file.headers["content-disposition"]).toMatch(new RegExp(`bmo-tasks-.*\\.${format}`));

    await switchUser();
    const imported = await importFile(format, file.text).expect(201);
    expect(imported.body).toEqual({ imported: 2, skipped: [] });
    const copy = (await exportAs("json").expect(200)).body as ExportFile;
    expect(copy.tasks).toEqual(original.tasks);
  });

  it("guards cells a spreadsheet would run as a formula", async () => {
    await seed();
    const csv = (await exportAs("csv").expect(200)).text;
    expect(csv).toContain(`"'=SUM(1) ""quoted"", with comma"`);
    expect(csv).not.toMatch(/^"?=/m);
  });

  it("previews without saving, lists new categories and explains skipped records", async () => {
    const csv = [
      "Title,due_at,importance,category,repeat_unit",
      "Good,2030-01-01T10:00:00+03:00,4,Garden,",
      ",2030-01-01T10:00:00Z,3,Work,",
      "Bad date,tomorrow,3,Work,",
      "Bad importance,,9,Work,",
      "Repeats without date,,3,Work,week",
    ].join("\n");
    const preview = await importFile("csv", csv, "/api/data/import/preview").expect(200);
    expect(preview.body.total).toBe(1);
    expect(preview.body.newCategories).toEqual(["Garden"]);
    expect(preview.body.tasks[0]).toMatchObject({ title: "Good", category: "Garden", isCompleted: false, steps: 0 });
    expect(preview.body.skipped.map((s: { record: number }) => s.record)).toEqual([2, 3, 4, 5]);
    expect(preview.body.skipped[1].reason).toMatch(/dueAt.*ISO 8601/);
    await exportAs("json").expect(404);
    const untouched = await request(ctx.app).get("/api/categories").set(auth()).expect(200);
    expect(untouched.body.categories.map((c: { name: string }) => c.name)).not.toContain("Garden");

    const result = await importFile("csv", csv).expect(201);
    expect(result.body.imported).toBe(1);
    expect(result.body.skipped).toHaveLength(4);
    const list = await request(ctx.app).get("/api/tasks").set(auth()).expect(200);
    expect(list.body.tasks[0]).toMatchObject({ title: "Good", dueAt: "2030-01-01T07:00:00.000Z", categoryName: "Garden" });
  });

  it("matches existing categories and tags regardless of case and leaves existing tasks alone", async () => {
    const existing = await createTask({ title: "Mine", tags: ["Lab"] });
    await importFile("csv", 'title,category,tags\nNew,work,"lab, LAB"').expect(201);
    const list = await request(ctx.app).get("/api/tasks?sort=title").set(auth()).expect(200);
    expect(list.body.tasks[0]).toEqual(existing.body.task);
    expect(list.body.tasks[1]).toMatchObject({ title: "New", categoryName: "Work", tags: ["Lab"] });
    const categories = await request(ctx.app).get("/api/categories").set(auth()).expect(200);
    expect(categories.body.categories).toHaveLength(3);
  });

  it.each(["json", "csv"])("keeps the occurrences of a repeating task in one series through %s", async (format) => {
    const first = await createTask({ title: "Laundry", dueAt: "2030-01-01T09:00:00Z", recurrence: { unit: "day", interval: 1 } });
    await request(ctx.app).patch(`/api/tasks/${first.body.task.id}`).set(auth()).send({ isCompleted: true }).expect(200);
    const file = await exportAs(format).expect(200);
    await switchUser();
    await importFile(format, file.text).expect(201);
    await importFile(format, file.text).expect(201);

    const list = await request(ctx.app).get("/api/tasks").set(auth()).expect(200);
    const copies = list.body.tasks as { id: string; seriesId: string; occurrenceIndex: number; isCompleted: boolean }[];
    expect(copies).toHaveLength(4);
    expect(new Set(copies.map((t) => t.seriesId)).size).toBe(2);
    expect(copies.map((t) => t.occurrenceIndex).sort()).toEqual([0, 0, 1, 1]);
  });

  it("starts a separate series for a repeated occurrence in a file instead of failing", async () => {
    const row = "Water,2030-01-01T09:00:00Z,day,1,0";
    const result = await importFile("csv", ["title,due_at,repeat_unit,series,occurrence", row, row].join("\n")).expect(201);
    expect(result.body.imported).toBe(2);
  });

  it("reads exports made before the app was renamed", async () => {
    const file = JSON.stringify({ format: "taps-export", version: 1, tasks: [{ title: "From before" }] });
    const result = await importFile("json", file).expect(201);
    expect(result.body.imported).toBe(1);
  });

  it("rejects files that are not exports", async () => {
    await importFile("json", "{nope").expect(400);
    await importFile("json", '{"tasks":[]}').expect(400);
    await importFile("json", '{"format":"bmo-export","version":2,"tasks":[{"title":"x"}]}').expect(400);
    await importFile("csv", "name,when\na,b").expect(400);
    await importFile("csv", "title\n").expect(400);
  });

  it("accepts files larger than the usual request limit", async () => {
    const rows = Array.from({ length: 3000 }, (_, i) => `Task ${i},${"x".repeat(500)}`);
    const result = await importFile("csv", ["title,description", ...rows].join("\n")).expect(201);
    expect(result.body.imported).toBe(3000);
  });

  it("survives more simultaneous imports than there are database connections", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => importFile("csv", `title,category\nT${i},New`)));
    expect(results.map((r) => r.status)).toEqual(Array(12).fill(201));
    const categories = await request(ctx.app).get("/api/categories").set(auth()).expect(200);
    expect(categories.body.categories).toHaveLength(4);
  });

  it("skips a record with text the database cannot store instead of failing the file", async () => {
    const file = JSON.stringify({ format: "bmo-export", version: 1, tasks: [{ title: "a\0b" }, { title: "Fine" }] });
    const result = await importFile("json", file).expect(201);
    expect(result.body).toMatchObject({ imported: 1, skipped: [{ record: 1 }] });
  });

  it("needs sign-in", async () => {
    await request(ctx.app).get("/api/data/export").expect(401);
    await request(ctx.app).post("/api/data/import").send({}).expect(401);
  });
});
