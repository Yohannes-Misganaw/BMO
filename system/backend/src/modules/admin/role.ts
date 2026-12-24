import { type Db, withTransaction } from "../../db/pool.js";

export async function setAdminRole(db: Db, identifier: string, admin: boolean): Promise<string | null> {
  return withTransaction(db, async (tx) => {
    const updated = await tx.query<{ user_id: string; username: string }>(
      `UPDATE users SET role = $2 WHERE lower(email) = lower($1) OR lower(username) = lower($1)
       RETURNING user_id, username`,
      [identifier, admin ? "admin" : "user"],
    );
    const user = updated.rows[0];
    if (!user) return null;
    if (!admin) await tx.query("DELETE FROM sessions WHERE user_id = $1 AND is_admin", [user.user_id]);
    return user.username;
  });
}
