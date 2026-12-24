import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createQuota } from "../src/app.js";
import { MAX_FAILED_LOGINS, MAX_FAILED_LOGINS_PER_ADDRESS } from "../src/middleware/rate-limit.js";
import { loadConfig } from "../src/config.js";
import { describeError, reportError } from "../src/lib/report-error.js";
import { purgeExpiredAccounts } from "../src/modules/account/maintenance.js";
import { recordHeartbeat } from "../src/modules/admin/health.js";
import { setAdminRole } from "../src/modules/admin/role.js";
import { recordProviderCall } from "../src/modules/ai/usage.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

type Registered = Awaited<ReturnType<typeof registerUser>>;

let ctx: TestContext;
let admin: Registered;
let user: Registered;
let adminToken: string;
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const get = (path: string, token = adminToken) => request(ctx.app).get(`/api/admin${path}`).set(bearer(token));
const post = (path: string, body: object = {}) =>
  request(ctx.app).post(`/api/admin${path}`).set(bearer(adminToken)).send(body);
const setLimits = (body: object) => request(ctx.app).patch("/api/admin/quotas").set(bearer(adminToken)).send(body);
const adminLogin = (who: Registered, password = who.password) =>
  request(ctx.app).post("/api/auth/admin/login").send({ identifier: who.email, password });
const useAi = (times: number, operation = "parse", userId = user.userId) =>
  ctx.db.query("INSERT INTO ai_usage_log (user_id, operation) SELECT $1, $2 FROM generate_series(1, $3)", [
    userId,
    operation,
    times,
  ]);

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  await ctx.db.query("DELETE FROM ai_provider_calls");
  await ctx.db.query("DELETE FROM service_heartbeats");
  ctx.ai.available = true;
  admin = await registerUser(ctx.app);
  user = await registerUser(ctx.app);
  await setAdminRole(ctx.db, admin.email.toUpperCase(), true);
  adminToken = (await adminLogin(admin).expect(200)).body.accessToken;
});
afterAll(async () => {
  await ctx.db.end();
});

describe("administrator sign-in", () => {
  it("accepts administrators only, and says why", async () => {
    await adminLogin(admin, "wrong123").expect(401);
    const denied = await adminLogin(user).expect(403);
    expect(denied.body.error.message).toMatch(/administrator access/);
  });

  it("keeps ordinary sessions out of every admin route, even an administrator's", async () => {
    for (const path of ["/overview", "/errors", "/actions", "/quotas", "/users", `/users/${user.userId}`]) {
      await get(path).expect(200);
      await get(path, user.accessToken).expect(403);
      await get(path, admin.accessToken).expect(403);
      await request(ctx.app).get(`/api/admin${path}`).expect(401);
    }
    const suspend = request(ctx.app).post(`/api/admin/users/${user.userId}/suspend`).set(bearer(admin.accessToken));
    await suspend.send({ reason: "Spam" }).expect(403);
  });

  it("ends within twelve hours and stops when the role is revoked", async () => {
    const hours = await ctx.db.query<{ h: number }>(
      "SELECT extract(epoch FROM expires_at - now())::float / 3600 AS h FROM sessions WHERE is_admin",
    );
    expect(hours.rows[0]!.h).toBeGreaterThan(11);
    expect(hours.rows[0]!.h).toBeLessThanOrEqual(12);
    expect(await setAdminRole(ctx.db, admin.username, false)).toBe(admin.username);
    await get("/overview").expect(401);
    expect(await setAdminRole(ctx.db, "nobody", true)).toBeNull();
  });
});

describe("repeated failed sign-ins", () => {
  it("blocks one account from one address, on both sign-in routes, without counting successes", async () => {
    const attempt = (who: Registered, password: string, path = "/api/auth/admin/login") =>
      request(ctx.app).post(path).send({ identifier: who.email, password });
    await attempt(admin, admin.password).expect(200);
    for (let n = 0; n < MAX_FAILED_LOGINS; n += 1) await attempt(admin, "wrong123").expect(401);
    const blocked = await attempt(admin, admin.password).expect(429);
    expect(blocked.body.error.code).toBe("too_many_attempts");
    await attempt(admin, admin.password, "/api/auth/login").expect(429);
    await attempt(user, user.password, "/api/auth/login").expect(200);
  });
});

describe("sign-in limits", () => {
  it("ignores requests that were never a rejected password", async () => {
    for (let n = 0; n <= MAX_FAILED_LOGINS; n += 1) {
      await request(ctx.app).post("/api/auth/login").send({ identifier: "careless@example.com" }).expect(400);
    }
    await request(ctx.app).post("/api/auth/login").send({ identifier: "careless@example.com", password: "x" }).expect(401);
  });

  it("stops one address from guessing across many names", async () => {
    const guess = (n: number) =>
      request(ctx.app)
        .post("/api/auth/login")
        .set("x-forwarded-for", "203.0.113.9")
        .send({ identifier: `someone${n}@example.com`, password: "wrong123" });
    const statuses = (await Promise.all(Array.from({ length: MAX_FAILED_LOGINS_PER_ADDRESS }, (_, n) => guess(n)))).map((r) => r.status);
    expect(new Set(statuses)).toEqual(new Set([401]));
    await guess(1000).expect(429);
  });
});

describe("suspension", () => {
  it("signs the user out, blocks them with a logged reason, and can be lifted", async () => {
    await post(`/users/${user.userId}/suspend`, {}).expect(400);
    const suspended = await post(`/users/${user.userId}/suspend`, { reason: "Automated abuse" }).expect(200);
    expect(suspended.body.user).toMatchObject({ status: "suspended", suspensionReason: "Automated abuse" });
    await request(ctx.app).get("/api/auth/me").set(bearer(user.accessToken)).expect(401);
    await request(ctx.app).post("/api/auth/refresh").send({ refreshToken: user.refreshToken }).expect(401);
    await request(ctx.app).post("/api/auth/login").send({ identifier: user.email, password: user.password }).expect(403);
    await post(`/users/${user.userId}/suspend`, { reason: "Again" }).expect(409);

    const lifted = await post(`/users/${user.userId}/lift-suspension`).expect(200);
    expect(lifted.body.user).toMatchObject({ status: "active", suspensionReason: null, suspendedAt: null });
    expect(lifted.body.actions.map((a: { action: string }) => a.action)).toEqual(["lift_suspension", "suspend"]);
    await request(ctx.app).post("/api/auth/login").send({ identifier: user.email, password: user.password }).expect(200);
    await post(`/users/${user.userId}/lift-suspension`).expect(409);

    const log = await get("/actions?limit=1").expect(200);
    expect(log.body.hasMore).toBe(true);
    expect(log.body.actions[0]).toMatchObject({ admin: admin.username, targetUsername: user.username });
  });

  it("does not apply to administrators or unknown accounts", async () => {
    await post(`/users/${admin.userId}/suspend`, { reason: "Oops" }).expect(403);
    await post("/users/00000000-0000-4000-8000-000000000000/suspend", { reason: "Ghost" }).expect(404);
    expect((await get("/actions").expect(200)).body.actions).toEqual([]);
  });

  it("keeps the audit trail when the accounts are gone", async () => {
    await post(`/users/${user.userId}/suspend`, { reason: "Automated abuse" }).expect(200);
    await ctx.db.query("DELETE FROM users");
    const left = await ctx.db.query("SELECT admin_username, target_username, admin_id FROM admin_actions");
    expect(left.rows).toEqual([{ admin_username: admin.username, target_username: user.username, admin_id: null }]);
  });
});

describe("user search", () => {
  it("finds accounts by name, email or status and never returns task content", async () => {
    await request(ctx.app).post("/api/tasks").set(bearer(user.accessToken)).send({ title: "Private thing" }).expect(201);
    await useAi(2);
    const found = await get(`/users?q=${user.username.toUpperCase()}`).expect(200);
    expect(found.body.users[0]).toMatchObject({ username: user.username, taskCount: 1, aiCallsToday: 2 });
    expect(found.body.users[0].lastActiveAt).toBeTruthy();
    const detail = await get(`/users/${user.userId}`).expect(200);
    expect(JSON.stringify([found.body, detail.body])).not.toMatch(/Private thing|password|avatar/i);

    expect((await get("/users?q=%25").expect(200)).body).toEqual({ users: [], total: 0 });
    expect((await get("/users?limit=1").expect(200)).body).toMatchObject({ total: 2, users: [{}] });
    await post(`/users/${user.userId}/suspend`, { reason: "Automated abuse" }).expect(200);
    const suspended = await get("/users?status=suspended").expect(200);
    expect(suspended.body.users.map((u: { id: string }) => u.id)).toEqual([user.userId]);
  });
});

describe("AI quotas", () => {
  it("applies a new limit to every user at once and logs the change", async () => {
    const quota = createQuota(ctx.db, loadConfig());
    const consume = () => quota.consume(user.userId, "UTC", "parse");
    expect((await get("/quotas").expect(200)).body).toEqual({
      limits: { parse: 3, recommend: 3, reminders: 3 },
      users: [],
      hasUsage: false,
    });
    await setLimits({ parse: 1 }).expect(200);
    expect(await consume()).toBeTruthy();
    expect(await consume()).toBeNull();
    await setLimits({ parse: 2 }).expect(200);
    expect(await consume()).toBeTruthy();
    await setLimits({ parse: 0 }).expect(200);
    expect(await consume()).toBeNull();
    expect(await quota.consume(user.userId, "UTC", "recommend")).toBeTruthy();

    await setLimits({ parse: 0 }).expect(200);
    const log = (await get("/actions").expect(200)).body.actions;
    expect(log.map((a: { details: object }) => a.details)).toEqual([
      { parse: { from: 2, to: 0 } },
      { parse: { from: 1, to: 2 } },
      { parse: { from: 3, to: 1 } },
    ]);
  });

  it("rejects limits out of range", async () => {
    for (const body of [{}, { parse: -1 }, { parse: 10_001 }, { parse: 1.5 }, { parse: "5" }, { weekly: 3 }]) {
      await setLimits(body).expect(400);
    }
  });

  it("lists users near or at a limit, counting only today and sharing the entry limit", async () => {
    await setLimits({ parse: 10, recommend: 5 }).expect(200);
    await useAi(5);
    await useAi(3, "evaluate");
    await useAi(5, "recommend");
    await useAi(7, "parse", admin.userId);
    await useAi(50, "reminders", admin.userId);
    await ctx.db.query("UPDATE ai_usage_log SET created_at = now() - interval '26 hours' WHERE operation = 'reminders'");
    const { users, hasUsage } = (await get("/quotas").expect(200)).body;
    expect(hasUsage).toBe(true);
    expect(users).toEqual([
      { userId: user.userId, username: user.username, group: "recommend", used: 5, limit: 5, status: "reached" },
      { userId: user.userId, username: user.username, group: "parse", used: 8, limit: 10, status: "near" },
    ]);
  });
});

describe("overview", () => {
  it("reports users, uptime, AI calls and estimated cost", async () => {
    await ctx.db.query("UPDATE users SET last_active_at = now() - interval '3 days' WHERE user_id = $1", [user.userId]);
    await ctx.db.query(
      `INSERT INTO service_heartbeats SELECT date_trunc('minute', now()) - make_interval(mins => m)
       FROM generate_series(1, 9) m WHERE m NOT IN (3, 4)`,
    );
    await recordHeartbeat(ctx.db);
    await recordHeartbeat(ctx.db);
    await useAi(3);
    await recordProviderCall(ctx.db, { operation: "parse", promptTokens: 1_000_000, completionTokens: 500_000 });

    const { body } = await get("/overview").expect(200);
    expect(body.users).toEqual({ total: 2, activeToday: 1, activeThisWeek: 2, suspended: 0 });
    expect(body.uptime.availability.ratio).toBeCloseTo(0.8, 1);
    expect(body.aiService).toEqual({ up: true, llm: true });
    expect(body.aiUsage.days).toHaveLength(14);
    expect(body.aiUsage.days.at(-1)).toMatchObject({ calls: 3, providerCalls: 1, tokens: 1_500_000 });
    expect(body.aiUsage.days.at(-1).cost).toBeCloseTo(0.45);
    expect(body.aiUsage.operationsToday).toEqual([{ operation: "parse", calls: 3 }]);
  });

  it("still answers when one metric or the AI service is unavailable", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    ctx.ai.available = false;
    await ctx.db.query("ALTER TABLE service_heartbeats RENAME TO moved");
    try {
      const { body } = await get("/overview").expect(200);
      expect(body.uptime).toBeNull();
      expect(body.users.total).toBe(2);
      expect(body.aiService).toEqual({ up: false, llm: false });
      await vi.waitFor(async () => expect((await get("/errors")).body.errors).toHaveLength(1));
    } finally {
      await ctx.db.query("ALTER TABLE moved RENAME TO service_heartbeats");
      quiet.mockRestore();
    }
  });
});

describe("error log", () => {
  const errors = async () => (await get("/errors").expect(200)).body.errors as Record<string, unknown>[];

  it("groups repeats, hides rejected values, and expires old entries", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    reportError("Job", new Error("Broken"));
    await vi.waitFor(async () => expect(await errors()).toHaveLength(1));
    reportError("Job", new Error("Broken"));
    await vi.waitFor(async () => expect((await errors())[0]).toMatchObject({ source: "Job", occurrences: 2 }));
    quiet.mockRestore();

    const rejected = await ctx.db.query("SELECT 'my secret task'::uuid").catch((error: unknown) => error);
    expect(describeError(rejected)).toBe("Database rejected a value (22P02)");

    await ctx.db.query("UPDATE error_logs SET last_at = now() - interval '31 days'");
    await purgeExpiredAccounts(ctx.db);
    expect(await errors()).toEqual([]);
  });

  it("groups errors that are reported at the same moment", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (let n = 0; n < 8; n += 1) reportError("Burst", new Error("Broken"));
    quiet.mockRestore();
    await vi.waitFor(async () => expect(await errors()).toMatchObject([{ source: "Burst", occurrences: 8 }]));
  });

  it("names the health check once", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(ctx.db, "query").mockRejectedValueOnce(new Error("Database down") as never);
    await request(ctx.app).get("/health").expect(500);
    await vi.waitFor(async () => expect((await errors())[0]!.source).toBe("GET /health"));
    quiet.mockRestore();
    vi.restoreAllMocks();
  });

  it("records failed requests without identifiers", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await ctx.db.query("ALTER TABLE admin_actions RENAME TO moved");
    try {
      await get(`/users/${user.userId}?q=private`).expect(500);
    } finally {
      await ctx.db.query("ALTER TABLE moved RENAME TO admin_actions");
    }
    await vi.waitFor(async () => expect(await errors()).toHaveLength(1));
    quiet.mockRestore();
    expect((await errors())[0]!.source).toBe("GET /api/admin/users/:userId");
  });
});
