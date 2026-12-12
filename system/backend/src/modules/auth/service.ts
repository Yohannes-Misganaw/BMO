import bcrypt from "bcryptjs";
import type { Config } from "../../config.js";
import { type Db, withTransaction } from "../../db/pool.js";
import { conflict, forbidden, unauthorized } from "../../lib/errors.js";
import { generateRefreshToken, hashRefreshToken, signAccessToken } from "./tokens.js";

export const DEFAULT_CATEGORIES = ["Academic", "Personal", "Work"] as const;

export type PublicUser = {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  timezone: string;
  role: "user" | "admin";
  createdAt: string;
};

type UserRow = {
  user_id: string;
  username: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  timezone: string;
  role: "user" | "admin";
  account_status: "active" | "suspended";
  created_at: Date;
};

export type ClientInfo = { deviceInfo?: string; ipAddress?: string };

export type AuthResult = { user: PublicUser; accessToken: string; refreshToken: string; expiresIn: number };

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.user_id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    timezone: row.timezone,
    role: row.role,
    createdAt: row.created_at.toISOString(),
  };
}

export class AuthService {
  private readonly dummyHash: string;

  constructor(
    private readonly db: Db,
    private readonly config: Config,
  ) {
    this.dummyHash = bcrypt.hashSync("dummy-password-for-timing", config.BCRYPT_ROUNDS);
  }

  async register(
    input: { email: string; username: string; password: string; displayName?: string; timezone?: string },
    client: ClientInfo,
  ): Promise<AuthResult> {
    const passwordHash = await bcrypt.hash(input.password, this.config.BCRYPT_ROUNDS);
    const user = await withTransaction(this.db, async (tx) => {
      const existing = await tx.query<{ email_taken: boolean; username_taken: boolean }>(
        `SELECT bool_or(lower(email) = lower($1)) AS email_taken, bool_or(lower(username) = lower($2)) AS username_taken
         FROM users WHERE lower(email) = lower($1) OR lower(username) = lower($2)`,
        [input.email, input.username],
      );
      if (existing.rows[0]?.email_taken) throw conflict("Email is already registered");
      if (existing.rows[0]?.username_taken) throw conflict("Username is already taken");

      const inserted = await tx.query<UserRow>(
        `INSERT INTO users (email, username, password_hash, display_name, timezone)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [input.email, input.username, passwordHash, input.displayName ?? null, input.timezone ?? "UTC"],
      );
      const row = inserted.rows[0]!;
      await tx.query(
        `INSERT INTO categories (user_id, name, is_default) SELECT $1, unnest($2::text[]), true`,
        [row.user_id, DEFAULT_CATEGORIES],
      );
      await tx.query("INSERT INTO notification_preferences (user_id) VALUES ($1)", [row.user_id]);
      return row;
    });
    return this.issueSession(user, client);
  }

  async login(identifier: string, password: string, client: ClientInfo): Promise<AuthResult> {
    const result = await this.db.query<UserRow>(
      "SELECT * FROM users WHERE lower(email) = lower($1) OR lower(username) = lower($1) LIMIT 1",
      [identifier],
    );
    const user = result.rows[0];
    const passwordOk = await bcrypt.compare(password, user?.password_hash ?? this.dummyHash);
    if (!user || !passwordOk) throw unauthorized("Invalid credentials");
    if (user.account_status === "suspended") throw forbidden("Account is suspended");
    return this.issueSession(user, client);
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    const newToken = generateRefreshToken();
    const result = await this.db.query<UserRow & { session_id: string }>(
      `UPDATE sessions s SET refresh_token_hash = $2, last_active_at = now()
       FROM users u
       WHERE s.refresh_token_hash = $1 AND s.expires_at > now() AND u.user_id = s.user_id
       RETURNING s.session_id, u.*`,
      [hashRefreshToken(refreshToken), hashRefreshToken(newToken)],
    );
    const row = result.rows[0];
    if (!row) throw unauthorized("Invalid or expired refresh token");
    if (row.account_status === "suspended") {
      await this.db.query("DELETE FROM sessions WHERE session_id = $1", [row.session_id]);
      throw forbidden("Account is suspended");
    }
    return {
      user: toPublicUser(row),
      accessToken: this.signFor(row, row.session_id),
      refreshToken: newToken,
      expiresIn: this.config.ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  async getUser(userId: string): Promise<PublicUser> {
    const result = await this.db.query<UserRow>("SELECT * FROM users WHERE user_id = $1", [userId]);
    if (!result.rows[0]) throw unauthorized();
    return toPublicUser(result.rows[0]);
  }

  async listSessions(userId: string, currentSessionId: string) {
    const result = await this.db.query<{
      session_id: string;
      device_info: string | null;
      ip_address: string | null;
      last_active_at: Date;
      created_at: Date;
      expires_at: Date;
    }>(
      `SELECT session_id, device_info, ip_address, last_active_at, created_at, expires_at
       FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_active_at DESC`,
      [userId],
    );
    return result.rows.map((r) => ({
      id: r.session_id,
      deviceInfo: r.device_info,
      ipAddress: r.ip_address,
      lastActiveAt: r.last_active_at.toISOString(),
      createdAt: r.created_at.toISOString(),
      expiresAt: r.expires_at.toISOString(),
      current: r.session_id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    const result = await this.db.query("DELETE FROM sessions WHERE user_id = $1 AND session_id = $2", [
      userId,
      sessionId,
    ]);
    return (result.rowCount ?? 0) > 0;
  }

  async revokeAllSessions(userId: string): Promise<number> {
    const result = await this.db.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
    return result.rowCount ?? 0;
  }

  private async issueSession(user: UserRow, client: ClientInfo): Promise<AuthResult> {
    const refreshToken = generateRefreshToken();
    const session = await this.db.query<{ session_id: string }>(
      `INSERT INTO sessions (user_id, refresh_token_hash, device_info, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING session_id`,
      [
        user.user_id,
        hashRefreshToken(refreshToken),
        client.deviceInfo?.slice(0, 255) ?? null,
        client.ipAddress ?? null,
        this.config.REFRESH_TOKEN_TTL_DAYS,
      ],
    );
    return {
      user: toPublicUser(user),
      accessToken: this.signFor(user, session.rows[0]!.session_id),
      refreshToken,
      expiresIn: this.config.ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  private signFor(user: UserRow, sessionId: string): string {
    return signAccessToken(
      { sub: user.user_id, sid: sessionId, role: user.role },
      this.config.JWT_SECRET,
      this.config.ACCESS_TOKEN_TTL_SECONDS,
    );
  }
}
