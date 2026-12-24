import type { Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

export const MAX_FAILED_LOGINS = 10;
export const MAX_FAILED_LOGINS_PER_ADDRESS = 100;

const addressOf = (req: Request) => ipKeyGenerator(req.ip ?? "");

function submittedAccount(req: Request): string {
  const identifier: unknown = (req.body as { identifier?: unknown } | undefined)?.identifier;
  return typeof identifier === "string" ? identifier.trim().toLowerCase().slice(0, 254) : "";
}

const limitRejectedPasswords = (limit: number, keyGenerator: (req: Request) => string): RequestHandler =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit,
    keyGenerator,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: "too_many_attempts", message: "Too many failed sign-ins. Wait 15 minutes, then try again." },
      });
    },
  });

export function limitFailedLogins(): RequestHandler[] {
  return [
    limitRejectedPasswords(MAX_FAILED_LOGINS_PER_ADDRESS, addressOf),
    limitRejectedPasswords(MAX_FAILED_LOGINS, (req) => `${addressOf(req)} ${submittedAccount(req)}`),
  ];
}
