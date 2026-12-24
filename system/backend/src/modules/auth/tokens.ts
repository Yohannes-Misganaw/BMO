import { createHash, type KeyObject, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";

export type AccessClaims = { sub: string; sid: string; role: "user" | "admin" };

export function signAccessToken(claims: AccessClaims, secret: string, ttlSeconds: number): string {
  return jwt.sign({ sid: claims.sid, role: claims.role }, secret, {
    algorithm: "HS256",
    subject: claims.sub,
    expiresIn: ttlSeconds,
  });
}

export function verifyAccessToken(token: string, secret: KeyObject): AccessClaims | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof payload === "string" || typeof payload.sub !== "string" || typeof payload.sid !== "string") {
      return null;
    }
    const role = payload.role === "admin" ? "admin" : "user";
    return { sub: payload.sub, sid: payload.sid, role };
  } catch {
    return null;
  }
}

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
