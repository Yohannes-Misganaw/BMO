import { createSecretKey } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Db } from "../db/pool.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import { reportError } from "../lib/report-error.js";
import { verifyAccessToken } from "../modules/auth/tokens.js";

export type AuthContext = {
  userId: string;
  sessionId: string;
  username: string;
  role: "user" | "admin";
  adminSession: boolean;
  timezone: string;
};

export function createAuthMiddleware(db: Db, jwtSecret: string): RequestHandler {
  const key = createSecretKey(jwtSecret, "utf8");
  return async (req: Request, res: Response, next: NextFunction) => {
    const header = req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw unauthorized();

    const claims = verifyAccessToken(token, key);
    if (!claims) throw unauthorized("Invalid or expired access token");

    const result = await db.query<{
      account_status: string;
      username: string;
      role: "user" | "admin";
      is_admin: boolean;
      timezone: string;
      touch: boolean;
    }>({
      name: "check-session",
      text: `SELECT u.account_status, u.username, u.role, s.is_admin, u.timezone,
                    COALESCE(u.last_active_at < now() - interval '5 minutes', true)
                      OR s.last_active_at < now() - interval '5 minutes' AS touch
             FROM sessions s
             JOIN users u ON u.user_id = s.user_id
             WHERE s.session_id = $1 AND s.user_id = $2 AND s.expires_at > now()`,
      values: [claims.sid, claims.sub],
    });
    const row = result.rows[0];
    if (!row) throw unauthorized("Session has been revoked");
    if (row.account_status === "suspended") throw forbidden("Account is suspended");

    if (row.touch) {
      await touch(db, claims.sub, claims.sid).catch((error: unknown) => reportError("Recording activity failed", error));
    }

    res.locals.auth = {
      userId: claims.sub,
      sessionId: claims.sid,
      username: row.username,
      role: row.role,
      adminSession: row.is_admin,
      timezone: row.timezone,
    };
    next();
  };
}

async function touch(db: Db, userId: string, sessionId: string): Promise<void> {
  await db.query(
    `WITH session AS (UPDATE sessions SET last_active_at = now() WHERE session_id = $2)
     UPDATE users SET last_active_at = now()
     WHERE user_id = (SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE SKIP LOCKED)`,
    [userId, sessionId],
  );
}

export const requireAdmin: RequestHandler = (_req, res, next) => {
  const auth = getAuth(res);
  if (auth.role !== "admin" || !auth.adminSession) throw forbidden("Administrator sign-in required");
  next();
};

export function getAuth(res: Response): AuthContext {
  const auth = res.locals.auth as AuthContext | undefined;
  if (!auth) throw unauthorized();
  return auth;
}
