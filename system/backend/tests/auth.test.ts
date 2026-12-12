import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

let ctx: TestContext;

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
});
afterAll(async () => {
  await ctx.db.end();
});

describe("auth", () => {
  it("registers a user, seeds default categories, and returns tokens", async () => {
    const user = await registerUser(ctx.app, { displayName: "Hope" });
    expect(user.accessToken).toBeTruthy();
    expect(user.refreshToken).toBeTruthy();

    const categories = await request(ctx.app)
      .get("/api/categories")
      .set("authorization", `Bearer ${user.accessToken}`)
      .expect(200);
    expect(categories.body.categories.map((c: { name: string }) => c.name).sort()).toEqual([
      "Academic",
      "Personal",
      "Work",
    ]);
  });

  it("rejects weak passwords and duplicate emails", async () => {
    const weak = await request(ctx.app)
      .post("/api/auth/register")
      .send({ email: "a@example.com", username: "abc", password: "lettersonly" })
      .expect(400);
    expect(weak.body.error.code).toBe("bad_request");

    const user = await registerUser(ctx.app);
    const dup = await request(ctx.app)
      .post("/api/auth/register")
      .send({ email: user.email.toUpperCase(), username: "someoneelse", password: "secret123" })
      .expect(409);
    expect(dup.body.error.message).toMatch(/email/i);
  });

  it("logs in by email or username and rejects bad credentials", async () => {
    const user = await registerUser(ctx.app);
    await request(ctx.app).post("/api/auth/login").send({ identifier: user.email, password: user.password }).expect(200);
    await request(ctx.app)
      .post("/api/auth/login")
      .send({ identifier: user.username.toUpperCase(), password: user.password })
      .expect(200);
    await request(ctx.app).post("/api/auth/login").send({ identifier: user.email, password: "wrong123" }).expect(401);
    await request(ctx.app).post("/api/auth/login").send({ identifier: "nobody", password: "wrong123" }).expect(401);
  });

  it("rotates refresh tokens and rejects reuse of the old one", async () => {
    const user = await registerUser(ctx.app);
    const first = await request(ctx.app).post("/api/auth/refresh").send({ refreshToken: user.refreshToken }).expect(200);
    expect(first.body.refreshToken).not.toBe(user.refreshToken);
    await request(ctx.app).post("/api/auth/refresh").send({ refreshToken: user.refreshToken }).expect(401);
    await request(ctx.app).post("/api/auth/refresh").send({ refreshToken: first.body.refreshToken }).expect(200);
  });

  it("revokes a session so its access token stops working immediately", async () => {
    const user = await registerUser(ctx.app);
    const second = await request(ctx.app)
      .post("/api/auth/login")
      .send({ identifier: user.email, password: user.password })
      .expect(200);

    const sessions = await request(ctx.app)
      .get("/api/auth/sessions")
      .set("authorization", `Bearer ${user.accessToken}`)
      .expect(200);
    expect(sessions.body.sessions).toHaveLength(2);
    const other = sessions.body.sessions.find((s: { current: boolean }) => !s.current);

    await request(ctx.app)
      .delete(`/api/auth/sessions/${other.id}`)
      .set("authorization", `Bearer ${user.accessToken}`)
      .expect(204);
    await request(ctx.app).get("/api/auth/me").set("authorization", `Bearer ${second.body.accessToken}`).expect(401);
    await request(ctx.app).get("/api/auth/me").set("authorization", `Bearer ${user.accessToken}`).expect(200);
  });

  it("blocks suspended accounts", async () => {
    const user = await registerUser(ctx.app);
    await ctx.db.query("UPDATE users SET account_status = 'suspended' WHERE user_id = $1", [user.userId]);
    await request(ctx.app).get("/api/auth/me").set("authorization", `Bearer ${user.accessToken}`).expect(403);
    await request(ctx.app).post("/api/auth/login").send({ identifier: user.email, password: user.password }).expect(403);
  });

  it("requires a bearer token", async () => {
    await request(ctx.app).get("/api/tasks").expect(401);
    await request(ctx.app).get("/api/tasks").set("authorization", "Bearer not-a-jwt").expect(401);
  });
});
