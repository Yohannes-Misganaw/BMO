import type { RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

export const MAX_FAILED_LOGINS = 10;

export function limitFailedLogins(): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: MAX_FAILED_LOGINS,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => {
      const identifier: unknown = (req.body as { identifier?: unknown } | undefined)?.identifier;
      const account = typeof identifier === "string" ? identifier.trim().toLowerCase().slice(0, 254) : "";
      return `${ipKeyGenerator(req.ip ?? "")} ${account}`;
    },
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: "too_many_attempts", message: "Too many failed sign-ins. Wait 15 minutes, then try again." },
      });
    },
  });
}
