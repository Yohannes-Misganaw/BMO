import bcrypt from "bcryptjs";
import type { Config } from "../../config.js";
import { type Db, type Queryable, withTransaction } from "../../db/pool.js";
import { conflict, forbidden, HttpError, unauthorized } from "../../lib/errors.js";
import type { AvatarType } from "../account/avatar.js";
import { markUnplanned } from "../dashboard/preferences.js";
import type { Mailer } from "../mail/mailer.js";
import { generateToken, hashToken, signAccessToken } from "./tokens.js";

export const DEFAULT_CATEGORIES = ["Academic", "Personal", "Work"] as const;

export type PublicUser = {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  timezone: string;
  role: "user" | "admin";
  workStart: string | null;
  workEnd: string | null;
  avatarUpdatedAt: string | null;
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
  deletion_scheduled_at: Date | null;
  work_start: string | null;
  work_end: string | null;
  avatar_updated_at: Date | null;
  created_at: Date;
};

const USER_COLUMNS = `u.user_id, u.username, u.email, u.password_hash, u.display_name, u.timezone, u.role,
  u.account_status, u.deletion_scheduled_at, to_char(u.work_start, 'HH24:MI') AS work_start,
  to_char(u.work_end, 'HH24:MI') AS work_end, u.avatar_updated_at, u.created_at`;

export const DELETION_DELAY_DAYS = 29;
const ADMIN_SESSION_HOURS = 12;
const RESET_TOKEN_TTL = "1 hour";
const MAX_RESET_EMAILS_PER_HOUR = 3;

export type ProfileUpdate = {
  displayName?: string | null;
  email?: string;
  timezone?: string;
  workHours?: { start: string; end: string } | null;
  password?: string;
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
    workStart: row.work_start,
    workEnd: row.work_end,
    avatarUpdatedAt: row.avatar_updated_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

export class AuthService {
  private readonly dummyHash: string;

  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly mailer: Mailer,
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
        `INSERT INTO users AS u (email, username, password_hash, display_name, timezone)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLUMNS}`,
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

  async adminLogin(identifier: string, password: string, client: ClientInfo): Promise<AuthResult> {
    const user = await this.verifyCredentials(identifier, password);
    if (user.role !== "admin") throw forbidden("This account does not have administrator access");
    if (user.deletion_scheduled_at) throw forbidden("This account is scheduled for deletion");
    return this.issueSession(user, client, true);
  }

  async login(identifier: string, password: string, client: ClientInfo, restore = false): Promise<AuthResult> {
    const user = await this.verifyCredentials(identifier, password);
    if (user.deletion_scheduled_at) {
      if (user.deletion_scheduled_at <= new Date()) throw unauthorized("Invalid credentials");
      if (!restore) {
        throw new HttpError(403, "deletion_scheduled", "This account is scheduled for deletion", {
          deletionScheduledAt: user.deletion_scheduled_at.toISOString(),
        });
      }
      const restored = await this.db.query(
        "UPDATE users SET deletion_scheduled_at = NULL WHERE user_id = $1 AND COALESCE(deletion_scheduled_at > now(), true)",
        [user.user_id],
      );
      if (!restored.rowCount) throw unauthorized("Invalid credentials");
    }
    return this.issueSession(user, client);
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    const newToken = generateToken();
    const result = await this.db.query<UserRow & { session_id: string }>(
      `UPDATE sessions s SET refresh_token_hash = $2, last_active_at = now()
       FROM users u
       WHERE s.refresh_token_hash = $1 AND s.expires_at > now() AND u.user_id = s.user_id
       RETURNING s.session_id, ${USER_COLUMNS}`,
      [hashToken(refreshToken), hashToken(newToken)],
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
    return toPublicUser(await this.findById(userId));
  }

  async updateProfile(userId: string, input: ProfileUpdate): Promise<PublicUser> {
    await withTransaction(this.db, async (tx) => {
      await tx.query("SELECT 1 FROM users WHERE user_id = $1 FOR UPDATE", [userId]);
      const current = await this.findById(userId, tx);
      const emailChanges = input.email !== undefined && input.email.toLowerCase() !== current.email.toLowerCase();
      if (emailChanges) await this.verifyPassword(current, input.password);

      const workHours =
        input.workHours === undefined ? { start: current.work_start, end: current.work_end } : input.workHours;
      try {
        await tx.query(
          `UPDATE users SET display_name = $2, email = $3, timezone = $4, work_start = $5::time, work_end = $6::time
           WHERE user_id = $1`,
          [
            userId,
            input.displayName === undefined ? current.display_name : input.displayName,
            input.email ?? current.email,
            input.timezone ?? current.timezone,
            workHours?.start ?? null,
            workHours?.end ?? null,
          ],
        );
      } catch (error) {
        if ((error as { code?: string }).code === "23505") throw conflict("Email is already registered");
        throw error;
      }
      if (emailChanges) await tx.query("DELETE FROM password_reset_tokens WHERE user_id = $1", [userId]);
      const timingChanges =
        (input.timezone ?? current.timezone) !== current.timezone ||
        (workHours?.start ?? null) !== current.work_start ||
        (workHours?.end ?? null) !== current.work_end;
      if (timingChanges) await markUnplanned(tx, userId);
    });
    return this.getUser(userId);
  }

  async setAvatar(userId: string, avatar: { data: Buffer; type: AvatarType } | null): Promise<PublicUser> {
    await this.db.query(
      `UPDATE users SET avatar = $2, avatar_type = $3::text, avatar_updated_at = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END
       WHERE user_id = $1`,
      [userId, avatar?.data ?? null, avatar?.type ?? null],
    );
    return this.getUser(userId);
  }

  async getAvatar(userId: string): Promise<{ data: Buffer; type: string } | null> {
    const result = await this.db.query<{ avatar: Buffer | null; avatar_type: string | null }>(
      "SELECT avatar, avatar_type FROM users WHERE user_id = $1",
      [userId],
    );
    const row = result.rows[0];
    return row?.avatar && row.avatar_type ? { data: row.avatar, type: row.avatar_type } : null;
  }

  async scheduleDeletion(userId: string, password: string): Promise<string> {
    await this.verifyPassword(await this.findById(userId), password);
    return withTransaction(this.db, async (tx) => {
      const updated = await tx.query<{ deletion_scheduled_at: Date }>(
        `UPDATE users SET deletion_scheduled_at = now() + make_interval(days => $2)
         WHERE user_id = $1 RETURNING deletion_scheduled_at`,
        [userId, DELETION_DELAY_DAYS],
      );
      await tx.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
      await tx.query("DELETE FROM push_devices WHERE user_id = $1", [userId]);
      return updated.rows[0]!.deletion_scheduled_at.toISOString();
    });
  }

  async requestPasswordReset(email: string): Promise<void> {
    const token = generateToken();
    const recipient = await withTransaction(this.db, async (tx) => {
      const account = await tx.query<{ user_id: string; email: string }>(
        "SELECT user_id, email FROM users WHERE lower(email) = lower($1) FOR UPDATE",
        [email],
      );
      const user = account.rows[0];
      if (!user) return null;
      const created = await tx.query(
        `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
         SELECT $1, $2, now() + $3::interval
         WHERE (SELECT count(*) FROM password_reset_tokens
                WHERE user_id = $2 AND created_at > now() - interval '1 hour') < $4`,
        [hashToken(token), user.user_id, RESET_TOKEN_TTL, MAX_RESET_EMAILS_PER_HOUR],
      );
      return created.rowCount ? user.email : null;
    });
    if (!recipient) return;
    const link = `${this.config.WEB_URL.replace(/\/$/, "")}/reset-password#token=${token}`;
    try {
      await this.mailer.send({
        to: recipient,
        subject: "Reset your TaPS password",
        text:
          `Someone asked to reset the password of your TaPS account. Choose a new one here:\n\n${link}\n\n` +
          "The link works once and expires in one hour. If this was not you, ignore this email.",
      });
    } catch (error) {
      await this.db.query("DELETE FROM password_reset_tokens WHERE token_hash = $1", [hashToken(token)]);
      throw error;
    }
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const invalidLink = () =>
      new HttpError(400, "reset_link_invalid", "This reset link has expired or was already used. Request a new one.");
    const live = await this.db.query("SELECT 1 FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > now()", [
      hashToken(token),
    ]);
    if (!live.rowCount) throw invalidLink();
    const passwordHash = await bcrypt.hash(password, this.config.BCRYPT_ROUNDS);
    await withTransaction(this.db, async (tx) => {
      const used = await tx.query<{ user_id: string }>(
        "DELETE FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > now() RETURNING user_id",
        [hashToken(token)],
      );
      const userId = used.rows[0]?.user_id;
      if (!userId) throw invalidLink();
      await tx.query("UPDATE users SET password_hash = $2 WHERE user_id = $1", [userId, passwordHash]);
      await tx.query("DELETE FROM password_reset_tokens WHERE user_id = $1", [userId]);
      await tx.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
    });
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

  private async findById(userId: string, q: Queryable = this.db): Promise<UserRow> {
    const result = await q.query<UserRow>({
      name: "find-user",
      text: `SELECT ${USER_COLUMNS} FROM users u WHERE user_id = $1`,
      values: [userId],
    });
    if (!result.rows[0]) throw unauthorized();
    return result.rows[0];
  }

  private async verifyPassword(user: UserRow, password: string | undefined): Promise<void> {
    if (!password || !(await bcrypt.compare(password, user.password_hash))) {
      throw new HttpError(403, "wrong_password", "That password is not correct");
    }
  }

  private async verifyCredentials(identifier: string, password: string): Promise<UserRow> {
    const result = await this.db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users u WHERE lower(email) = lower($1) OR lower(username) = lower($1) LIMIT 1`,
      [identifier],
    );
    const user = result.rows[0];
    const passwordOk = await bcrypt.compare(password, user?.password_hash ?? this.dummyHash);
    if (!user || !passwordOk) throw unauthorized("Invalid credentials");
    if (user.account_status === "suspended") throw forbidden("Account is suspended");
    return user;
  }

  private async issueSession(user: UserRow, client: ClientInfo, admin = false): Promise<AuthResult> {
    const refreshToken = generateToken();
    const session = await this.db.query<{ session_id: string }>(
      `INSERT INTO sessions (user_id, refresh_token_hash, device_info, ip_address, expires_at, is_admin)
       VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5), $6) RETURNING session_id`,
      [
        user.user_id,
        hashToken(refreshToken),
        client.deviceInfo?.slice(0, 255) ?? null,
        client.ipAddress ?? null,
        admin ? ADMIN_SESSION_HOURS : this.config.REFRESH_TOKEN_TTL_DAYS * 24,
        admin,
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
