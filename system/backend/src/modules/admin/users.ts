import { type Db, withTransaction } from "../../db/pool.js";
import { conflict, forbidden, notFound } from "../../lib/errors.js";

export type UserFilter = { q?: string; status?: "active" | "suspended"; limit: number; offset: number };

export type AdminUser = {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  role: "user" | "admin";
  status: "active" | "suspended";
  suspensionReason: string | null;
  suspendedAt: string | null;
  deletionScheduledAt: string | null;
  createdAt: string;
  lastActiveAt: string | null;
  taskCount: number;
  aiCallsToday: number;
};

type Row = {
  user_id: string;
  username: string;
  email: string;
  display_name: string | null;
  role: "user" | "admin";
  account_status: "active" | "suspended";
  suspension_reason: string | null;
  suspended_at: Date | null;
  deletion_scheduled_at: Date | null;
  created_at: Date;
  last_active_at: Date | null;
  task_count: number;
  ai_calls: number;
};

type ActionRow = {
  action_id: string;
  admin_username: string;
  action: string;
  target_user_id: string | null;
  target_username: string | null;
  reason: string | null;
  details: Record<string, unknown>;
  created_at: Date;
};

export type Admin = { id: string; username: string };

const USER_SELECT = `
  SELECT u.user_id, u.username, u.email, u.display_name, u.role, u.account_status, u.suspension_reason, u.suspended_at,
         u.deletion_scheduled_at, u.created_at, u.last_active_at,
         (SELECT count(*)::int FROM tasks t WHERE t.user_id = u.user_id) AS task_count,
         (SELECT count(*)::int FROM ai_usage_log l
          WHERE l.user_id = u.user_id
            AND l.created_at >= date_trunc('day', now() AT TIME ZONE u.timezone) AT TIME ZONE u.timezone) AS ai_calls
  FROM users u`;

const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

function toUser(row: Row): AdminUser {
  return {
    id: row.user_id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.account_status,
    suspensionReason: row.suspension_reason,
    suspendedAt: row.suspended_at?.toISOString() ?? null,
    deletionScheduledAt: row.deletion_scheduled_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    lastActiveAt: row.last_active_at?.toISOString() ?? null,
    taskCount: row.task_count,
    aiCallsToday: row.ai_calls,
  };
}

const toAction = (row: ActionRow) => ({
  id: row.action_id,
  admin: row.admin_username,
  action: row.action,
  targetUserId: row.target_user_id,
  targetUsername: row.target_username,
  reason: row.reason,
  details: row.details,
  createdAt: row.created_at.toISOString(),
});

export class AdminUserService {
  constructor(private readonly db: Db) {}

  async list({ q, status, limit, offset }: UserFilter): Promise<{ users: AdminUser[]; total: number }> {
    const where = `WHERE ($1::text IS NULL OR u.username ILIKE $1 OR u.email ILIKE $1 OR u.display_name ILIKE $1)
                     AND ($2::text IS NULL OR u.account_status = $2)`;
    const params = [q ? `%${escapeLike(q)}%` : null, status ?? null];
    const [page, total] = await Promise.all([
      this.db.query<Row>(`${USER_SELECT} ${where} ORDER BY u.created_at DESC, u.user_id LIMIT $3 OFFSET $4`, [
        ...params,
        limit,
        offset,
      ]),
      this.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users u ${where}`, params),
    ]);
    return { users: page.rows.map(toUser), total: total.rows[0]!.n };
  }

  async get(userId: string) {
    const [user, actions] = await Promise.all([
      this.db.query<Row>(`${USER_SELECT} WHERE u.user_id = $1`, [userId]),
      this.db.query<ActionRow>(
        "SELECT * FROM admin_actions WHERE target_user_id = $1 ORDER BY created_at DESC LIMIT 20",
        [userId],
      ),
    ]);
    if (!user.rows[0]) throw notFound("User not found");
    return { user: toUser(user.rows[0]), actions: actions.rows.map(toAction) };
  }

  async setSuspended(admin: Admin, userId: string, suspended: boolean, reason: string | null): Promise<void> {
    await withTransaction(this.db, async (tx) => {
      const found = await tx.query<{ username: string; role: string; account_status: string }>(
        "SELECT username, role, account_status FROM users WHERE user_id = $1 FOR UPDATE",
        [userId],
      );
      const target = found.rows[0];
      if (!target) throw notFound("User not found");
      if (target.role === "admin") throw forbidden("Administrator accounts cannot be suspended here");
      if ((target.account_status === "suspended") === suspended) {
        throw conflict(suspended ? "This account is already suspended" : "This account is not suspended");
      }
      await tx.query(
        `UPDATE users SET account_status = CASE WHEN $2 THEN 'suspended' ELSE 'active' END,
                          suspension_reason = CASE WHEN $2 THEN $3 END,
                          suspended_at = CASE WHEN $2 THEN now() END
         WHERE user_id = $1`,
        [userId, suspended, reason],
      );
      if (suspended) await tx.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
      await tx.query(
        `INSERT INTO admin_actions (admin_id, admin_username, action, target_user_id, target_username, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [admin.id, admin.username, suspended ? "suspend" : "lift_suspension", userId, target.username, reason],
      );
    });
  }

  async listActions(limit: number, offset: number) {
    const rows = await this.db.query<ActionRow>(
      "SELECT * FROM admin_actions ORDER BY created_at DESC, action_id LIMIT $1 OFFSET $2",
      [limit + 1, offset],
    );
    return { actions: rows.rows.slice(0, limit).map(toAction), hasMore: rows.rows.length > limit };
  }
}
