import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { createQuota } from "../src/app.js";
import { MAX_AVATAR_BYTES } from "../src/modules/account/avatar.js";
import { purgeExpiredAccounts } from "../src/modules/account/maintenance.js";
import { UnconfiguredPushSender } from "../src/modules/notifications/push.js";
import { ReminderScheduler } from "../src/modules/notifications/scheduler.js";
import { registerUser, resetDb, setup, type TestContext } from "./helpers.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const DAY_MS = 86_400_000;

let ctx: TestContext;
let user: Awaited<ReturnType<typeof registerUser>>;
const auth = () => ({ authorization: `Bearer ${user.accessToken}` });
const patchMe = (body: object) => request(ctx.app).patch("/api/auth/me").set(auth()).send(body);
const login = (password: string, extra: object = {}) =>
  request(ctx.app).post("/api/auth/login").send({ identifier: user.email, password, ...extra });
const deleteMe = (password: string) => request(ctx.app).delete("/api/auth/me").set(auth()).send({ password });

async function requestReset(email = user.email): Promise<string> {
  const before = ctx.mailer.sent.length;
  await request(ctx.app).post("/api/auth/password/forgot").send({ email }).expect(202);
  await vi.waitFor(() => expect(ctx.mailer.sent.length).toBe(before + 1));
  const token = /reset-password#token=([\w-]+)/.exec(ctx.mailer.sent.at(-1)!.text)?.[1];
  expect(token).toBeTruthy();
  return token!;
}

async function expectSignedOut(session: { accessToken: string; refreshToken: string }) {
  await request(ctx.app).get("/api/auth/me").set({ authorization: `Bearer ${session.accessToken}` }).expect(401);
  await request(ctx.app).post("/api/auth/refresh").send({ refreshToken: session.refreshToken }).expect(401);
}

beforeAll(async () => {
  ctx = await setup();
});
beforeEach(async () => {
  await resetDb(ctx.db);
  ctx.mailer.sent = [];
  user = await registerUser(ctx.app);
});
afterAll(async () => {
  await ctx.db.end();
});

describe("profile", () => {
  it("updates name, time zone and working hours, and clears them again", async () => {
    const updated = await patchMe({
      displayName: "Hope",
      timezone: "Africa/Addis_Ababa",
      workHours: { start: "09:00", end: "17:30" },
    }).expect(200);
    expect(updated.body.user).toMatchObject({
      displayName: "Hope",
      timezone: "Africa/Addis_Ababa",
      workStart: "09:00",
      workEnd: "17:30",
      email: user.email,
    });
    const cleared = await patchMe({ displayName: "", workHours: null }).expect(200);
    expect(cleared.body.user).toMatchObject({ displayName: null, workStart: null, timezone: "Africa/Addis_Ababa" });
  });

  it("rejects working hours that end before they start and unknown time zones", async () => {
    await patchMe({ workHours: { start: "17:00", end: "09:00" } }).expect(400);
    await patchMe({ timezone: "Mars/Base" }).expect(400);
    await patchMe({}).expect(400);
  });

  it("needs the current password to change the email address", async () => {
    await patchMe({ email: "new@example.com" }).expect(403);
    await patchMe({ email: "new@example.com", password: "wrong123" }).expect(403);
    const changed = await patchMe({ email: "new@example.com", password: user.password }).expect(200);
    expect(changed.body.user.email).toBe("new@example.com");
  });

  it("refuses an email address another account uses", async () => {
    const other = await registerUser(ctx.app);
    await patchMe({ email: other.email.toUpperCase(), password: user.password }).expect(409);
  });

  it("stores, serves and removes a profile picture", async () => {
    const put = await request(ctx.app).put("/api/auth/me/avatar").set(auth()).type("image/png").send(PNG).expect(200);
    expect(put.body.user.avatarUpdatedAt).toBeTruthy();
    const got = await request(ctx.app).get("/api/auth/me/avatar").set(auth()).expect(200);
    expect(got.headers["content-type"]).toBe("image/png");
    expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);
    await request(ctx.app).delete("/api/auth/me/avatar").set(auth()).expect(200);
    await request(ctx.app).get("/api/auth/me/avatar").set(auth()).expect(404);
  });

  it("rejects files that are not images and images that are too large", async () => {
    const put = (body: Buffer) => request(ctx.app).put("/api/auth/me/avatar").set(auth()).type("image/png").send(body);
    await put(Buffer.from("<svg onload=alert(1)>")).expect(400);
    await put(Buffer.concat([PNG, Buffer.alloc(MAX_AVATAR_BYTES)])).expect(413);
  });
});

describe("password reset", () => {
  it("emails a link that sets a new password and signs out every session", async () => {
    const second = (await login(user.password).expect(200)).body as { accessToken: string; refreshToken: string };
    const token = await requestReset(user.email.toUpperCase());
    await request(ctx.app).post("/api/auth/password/reset").send({ token, password: "brandnew1" }).expect(204);
    await expectSignedOut(user);
    await expectSignedOut(second);
    await login(user.password).expect(401);
    await login("brandnew1").expect(200);
  });

  it("accepts a link only once, and older links stop working after a reset", async () => {
    const first = await requestReset();
    const second = await requestReset();
    await request(ctx.app).post("/api/auth/password/reset").send({ token: second, password: "brandnew1" }).expect(204);
    for (const token of [first, second]) {
      const again = await request(ctx.app).post("/api/auth/password/reset").send({ token, password: "another12" });
      expect(again.status).toBe(400);
      expect(again.body.error.code).toBe("reset_link_invalid");
    }
  });

  it("rejects an expired link and keeps the link when the new password is too weak", async () => {
    const token = await requestReset();
    await request(ctx.app).post("/api/auth/password/reset").send({ token, password: "short" }).expect(400);
    await ctx.db.query("UPDATE password_reset_tokens SET expires_at = now() - interval '1 second'");
    await request(ctx.app).post("/api/auth/password/reset").send({ token, password: "brandnew1" }).expect(400);
    await login(user.password).expect(200);
  });

  it("answers the same for unknown addresses and sends nothing", async () => {
    const known = await request(ctx.app).post("/api/auth/password/forgot").send({ email: user.email }).expect(202);
    await vi.waitFor(() => expect(ctx.mailer.sent).toHaveLength(1));
    const unknown = await request(ctx.app)
      .post("/api/auth/password/forgot")
      .send({ email: "nobody@example.com" })
      .expect(202);
    expect(unknown.body).toEqual(known.body);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ctx.mailer.sent).toHaveLength(1);
  });

  it("sends at most three links an hour", async () => {
    await Promise.all(
      Array.from({ length: 8 }, () => request(ctx.app).post("/api/auth/password/forgot").send({ email: user.email })),
    );
    await vi.waitFor(() => expect(ctx.mailer.sent.length).toBeGreaterThanOrEqual(3));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(ctx.mailer.sent).toHaveLength(3);
  });
});

describe("failed reset emails", () => {
  it("do not use up the hourly limit", async () => {
    const send = vi.spyOn(ctx.mailer, "send").mockRejectedValue(new Error("SMTP down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await request(ctx.app).post("/api/auth/password/forgot").send({ email: user.email }).expect(202);
      await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(attempt));
    }
    send.mockRestore();
    log.mockRestore();
    for (let link = 1; link <= 3; link += 1) await requestReset();
  });
});

describe("account deletion", () => {
  it("needs the password, then signs out everywhere and blocks sign-in", async () => {
    await deleteMe("wrong123").expect(403);
    await request(ctx.app).get("/api/auth/me").set(auth()).expect(200);

    const second = (await login(user.password).expect(200)).body as { accessToken: string; refreshToken: string };
    const deleted = await deleteMe(user.password).expect(200);
    const days = (new Date(deleted.body.deletionScheduledAt).getTime() - Date.now()) / DAY_MS;
    expect(days).toBeGreaterThan(28);
    expect(days).toBeLessThan(30);
    await expectSignedOut(user);
    await expectSignedOut(second);

    const blocked = await login(user.password).expect(403);
    expect(blocked.body.error.code).toBe("deletion_scheduled");
    await login("wrong123", { restore: true }).expect(401);
  });

  it("restores the account when the owner signs in with restore", async () => {
    await deleteMe(user.password).expect(200);
    const attempts = await Promise.all(Array.from({ length: 4 }, () => login(user.password, { restore: true })));
    expect(attempts.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    await login(user.password).expect(200);
  });

  it("cannot restore an account whose date has passed, even before the purge runs", async () => {
    await deleteMe(user.password).expect(200);
    await ctx.db.query("UPDATE users SET deletion_scheduled_at = now() - interval '1 second'");
    await login(user.password).expect(401);
    await login(user.password, { restore: true }).expect(401);
    expect(await purgeExpiredAccounts(ctx.db)).toBe(1);
  });

  it("purges only accounts whose date has passed, with all their data", async () => {
    const waiting = await registerUser(ctx.app);
    await request(ctx.app).post("/api/tasks").set(auth()).send({ title: "Old task" }).expect(201);
    await deleteMe(user.password).expect(200);
    await request(ctx.app)
      .delete("/api/auth/me")
      .set({ authorization: `Bearer ${waiting.accessToken}` })
      .send({ password: waiting.password })
      .expect(200);
    await ctx.db.query("UPDATE users SET deletion_scheduled_at = now() - interval '1 minute' WHERE user_id = $1", [
      user.userId,
    ]);
    expect(await purgeExpiredAccounts(ctx.db)).toBe(1);
    const left = await ctx.db.query<{ user_id: string }>("SELECT user_id FROM users");
    expect(left.rows.map((r) => r.user_id)).toEqual([waiting.userId]);
    expect((await ctx.db.query("SELECT 1 FROM tasks")).rowCount).toBe(0);
  });
});

describe("reminders and the account", () => {
  const scheduler = () =>
    new ReminderScheduler(ctx.db, ctx.ai, createQuota(ctx.db, loadConfig()), new UnconfiguredPushSender(), {
      push: { attempts: 1, baseDelayMs: 0 },
      batchSize: 50,
    });
  const addTask = () =>
    request(ctx.app)
      .post("/api/tasks")
      .set(auth())
      .send({ title: "Essay", dueAt: new Date(Date.now() + 3 * DAY_MS).toISOString() })
      .expect(201);

  it("plans inside working hours when they overlap the delivery window", async () => {
    ctx.ai.reminderCalls = [];
    await patchMe({ workHours: { start: "09:00", end: "22:00" } }).expect(200);
    await addTask();
    expect(await scheduler().planPending()).toBe(1);
    expect(ctx.ai.reminderCalls.at(-1)).toMatchObject({ windowStart: "09:00", windowEnd: "21:00" });

    await patchMe({ workHours: { start: "22:00", end: "23:00" } }).expect(200);
    expect(await scheduler().planPending()).toBe(1);
    expect(ctx.ai.reminderCalls.at(-1)).toMatchObject({ windowStart: "08:00", windowEnd: "21:00" });
  });

  it("neither plans nor delivers for an account scheduled for deletion", async () => {
    await addTask();
    await ctx.db.query("UPDATE notification_preferences SET window_start = '00:00', window_end = '24:00'");
    await ctx.db.query(
      `INSERT INTO reminders (task_id, user_id, scheduled_at) SELECT task_id, user_id, now() - interval '1 minute' FROM tasks`,
    );
    await deleteMe(user.password).expect(200);
    expect(await scheduler().planPending()).toBe(0);
    expect(await scheduler().deliverDue()).toBe(0);
    await login(user.password, { restore: true }).expect(200);
    expect(await scheduler().deliverDue()).toBe(1);
  });
});
