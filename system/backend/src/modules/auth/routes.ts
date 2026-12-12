import { type Request, type RequestHandler, Router } from "express";
import { z } from "zod";
import { getAuth } from "../../middleware/auth.js";
import { notFound } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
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
});

const refreshSchema = z.object({ refreshToken: z.string().min(1) });

function clientInfo(req: Request): ClientInfo {
  return { deviceInfo: req.header("user-agent"), ipAddress: req.ip };
}

export function authRoutes(service: AuthService, requireAuth: RequestHandler): Router {
  const router = Router();

  router.post("/register", async (req, res) => {
    const body = parseWith(registerSchema, req.body);
    res.status(201).json(await service.register(body, clientInfo(req)));
  });

  router.post("/login", async (req, res) => {
    const body = parseWith(loginSchema, req.body);
    res.json(await service.login(body.identifier, body.password, clientInfo(req)));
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
