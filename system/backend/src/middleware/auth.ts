import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Db } from "../db/pool.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import { verifyAccessToken } from "../modules/auth/tokens.js";

export type AuthContext = { userId: string; sessionId: string; role: "user" | "admin"; timezone: string };

export function createAuthMiddleware(db: Db, jwtSecret: string): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const header = req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw unauthorized();

    const claims = verifyAccessToken(token, jwtSecret);
    if (!claims) throw unauthorized("Invalid or expired access token");

    const result = await db.query<{ account_status: string; role: "user" | "admin"; timezone: string }>(
      `SELECT u.account_status, u.role, u.timezone FROM sessions s JOIN users u ON u.user_id = s.user_id
       WHERE s.session_id = $1 AND s.user_id = $2 AND s.expires_at > now()`,
      [claims.sid, claims.sub],
    );
    const row = result.rows[0];
    if (!row) throw unauthorized("Session has been revoked");
    if (row.account_status === "suspended") throw forbidden("Account is suspended");

    res.locals.auth = { userId: claims.sub, sessionId: claims.sid, role: row.role, timezone: row.timezone };
    next();
  };
}

export function getAuth(res: Response): AuthContext {
  const auth = res.locals.auth as AuthContext | undefined;
  if (!auth) throw unauthorized();
  return auth;
}
