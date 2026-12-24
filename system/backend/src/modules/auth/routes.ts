import express, { type Request, type RequestHandler, Router } from "express";
import { z } from "zod";
import { getAuth } from "../../middleware/auth.js";
import { limitFailedLogins } from "../../middleware/rate-limit.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { reportError } from "../../lib/report-error.js";
import { parseWith } from "../../lib/validate.js";
import { detectAvatarType, MAX_AVATAR_BYTES } from "../account/avatar.js";
import type { AuthService, ClientInfo } from "./service.js";

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128)
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/\d/, "Password must contain a digit");

const timezoneSchema = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[A-Za-z0-9_.-]+$/, "Username may contain letters, digits, '_', '.', '-'"),
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(100).optional(),
  timezone: timezoneSchema.optional(),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
  restore: z.boolean().optional(),
});

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");

const profileSchema = z
  .object({
    displayName: z.string().trim().max(100).nullable().transform((value) => value || null).optional(),
    email: z.string().trim().email().max(254).optional(),
    timezone: timezoneSchema.optional(),
    workHours: z
      .object({ start: clock, end: clock })
      .refine((v) => v.start < v.end, "Working hours must start before they end")
      .nullable()
      .optional(),
    password: z.string().max(128).optional(),
  })
  .refine((v) => Object.keys(v).some((key) => key !== "password"), "At least one field is required");

const passwordConfirmSchema = z.object({ password: z.string().min(1).max(128) });
const forgotSchema = z.object({ email: z.string().trim().email().max(254) });
const resetSchema = z.object({ token: z.string().min(1).max(200), password: passwordSchema });

const refreshSchema = z.object({ refreshToken: z.string().min(1) });

function clientInfo(req: Request): ClientInfo {
  return { deviceInfo: req.header("user-agent"), ipAddress: req.ip?.replace(/^::ffff:/, "") };
}

export function authRoutes(service: AuthService, requireAuth: RequestHandler): Router {
  const router = Router();
  const failedLogins = limitFailedLogins();

  router.post("/register", async (req, res) => {
    const body = parseWith(registerSchema, req.body);
    res.status(201).json(await service.register(body, clientInfo(req)));
  });

  router.post("/login", ...failedLogins, async (req, res) => {
    const body = parseWith(loginSchema, req.body);
    res.json(await service.login(body.identifier, body.password, clientInfo(req), body.restore));
  });

  router.post("/admin/login", ...failedLogins, async (req, res) => {
    const body = parseWith(loginSchema.omit({ restore: true }), req.body);
    res.json(await service.adminLogin(body.identifier, body.password, clientInfo(req)));
  });

  router.post("/refresh", async (req, res) => {
    const body = parseWith(refreshSchema, req.body);
    res.json(await service.refresh(body.refreshToken));
  });

  router.post("/logout", requireAuth, async (_req, res) => {
    const auth = getAuth(res);
    await service.revokeSession(auth.userId, auth.sessionId);
    res.status(204).end();
  });

  router.get("/me", requireAuth, async (_req, res) => {
    res.json({ user: await service.getUser(getAuth(res).userId) });
  });

  router.patch("/me", requireAuth, async (req, res) => {
    const body = parseWith(profileSchema, req.body);
    res.json({ user: await service.updateProfile(getAuth(res).userId, body) });
  });

  router.delete("/me", requireAuth, async (req, res) => {
    const { password } = parseWith(passwordConfirmSchema, req.body);
    res.json({ deletionScheduledAt: await service.scheduleDeletion(getAuth(res).userId, password) });
  });

  router.get("/me/avatar", requireAuth, async (_req, res) => {
    const avatar = await service.getAvatar(getAuth(res).userId);
    if (!avatar) throw notFound("No profile picture");
    res.set("cache-control", "private, no-cache").type(avatar.type).send(avatar.data);
  });

  router.put(
    "/me/avatar",
    requireAuth,
    express.raw({ type: () => true, limit: MAX_AVATAR_BYTES }),
    async (req, res) => {
      const data: unknown = req.body;
      const type = Buffer.isBuffer(data) ? detectAvatarType(data) : null;
      if (!Buffer.isBuffer(data) || !type) throw badRequest("Use a PNG, JPEG or WebP image");
      res.json({ user: await service.setAvatar(getAuth(res).userId, { data, type }) });
    },
  );

  router.delete("/me/avatar", requireAuth, async (_req, res) => {
    res.json({ user: await service.setAvatar(getAuth(res).userId, null) });
  });

  router.post("/password/forgot", async (req, res) => {
    const { email } = parseWith(forgotSchema, req.body);
    void service
      .requestPasswordReset(email)
      .catch((error: unknown) => reportError("Password reset email failed", error));
    res.status(202).json({ message: "If that address has an account, a reset link is on its way." });
  });

  router.post("/password/reset", async (req, res) => {
    const { token, password } = parseWith(resetSchema, req.body);
    await service.resetPassword(token, password);
    res.status(204).end();
  });

  router.get("/sessions", requireAuth, async (_req, res) => {
    const auth = getAuth(res);
    res.json({ sessions: await service.listSessions(auth.userId, auth.sessionId) });
  });

  router.delete("/sessions/:sessionId", requireAuth, async (req, res) => {
    const sessionId = parseWith(z.string().uuid(), req.params.sessionId);
    const removed = await service.revokeSession(getAuth(res).userId, sessionId);
    if (!removed) throw notFound("Session not found");
    res.status(204).end();
  });

  router.delete("/sessions", requireAuth, async (_req, res) => {
    const revoked = await service.revokeAllSessions(getAuth(res).userId);
    res.json({ revoked });
  });

  return router;
}
