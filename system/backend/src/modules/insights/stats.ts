import type { Db } from "../../db/pool.js";

export type StatsPeriod = "week" | "month";

const PERIODS: Record<StatsPeriod, number> = { week: 7, month: 30 };

export type Stats = {
  period: StatsPeriod;
  from: string;
  to: string;
  totals: { completed: number; previousCompleted: number; deferred: number; averageLeadHours: number | null };
  days: { date: string; completed: number }[];
  categories: { id: string; name: string; completed: number; total: number; rate: number }[];
  enoughHistory: boolean;
};

export async function loadStats(db: Db, userId: string, timezone: string, period: StatsPeriod): Promise<Stats> {
  const days = PERIODS[period];
  const range = await db.query<{ from_at: Date; to_at: Date; previous_at: Date; enough: boolean }>(
    `SELECT (today - ($2::int - 1))::timestamp AT TIME ZONE $1 AS from_at, now() AS to_at,
            (today - (2 * $2::int - 1))::timestamp AT TIME ZONE $1 AS previous_at,
            COALESCE((SELECT min(created_at) FROM tasks WHERE user_id = $3) <= now() - interval '7 days', false) AS enough
     FROM (SELECT (now() AT TIME ZONE $1)::date AS today) d`,
    [timezone, days, userId],
  );
  const { from_at: from, to_at: to, previous_at: previous, enough } = range.rows[0]!;

  const [totals, perDay, categories] = await Promise.all([
    db.query<{ completed: number; previous: number; deferred: number; lead: number | null }>(
      `SELECT count(*) FILTER (WHERE completed_at >= $2)::int AS completed,
              count(*) FILTER (WHERE completed_at < $2)::int AS previous,
              (SELECT count(DISTINCT task_id)::int FROM task_deferrals
               WHERE user_id = $1 AND created_at >= $2 AND created_at <= $4) AS deferred,
              (avg(extract(epoch FROM GREATEST(completed_at - created_at, interval '0')) / 3600)
                FILTER (WHERE completed_at >= $2))::float AS lead
       FROM tasks WHERE user_id = $1 AND is_completed AND completed_at >= $3 AND completed_at <= $4`,
      [userId, from, previous, to],
    ),
    db.query<{ day: string; completed: number }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, count(t.task_id)::int AS completed
       FROM generate_series(($2::timestamptz AT TIME ZONE $4)::date, ($3::timestamptz AT TIME ZONE $4)::date,
                            interval '1 day') AS day
       LEFT JOIN tasks t ON t.user_id = $1 AND t.is_completed AND t.completed_at >= $2 AND t.completed_at <= $3
         AND (t.completed_at AT TIME ZONE $4)::date = day::date
       GROUP BY day ORDER BY day`,
      [userId, from, to, timezone],
    ),
    db.query<{ category_id: string; name: string; completed: number; total: number }>(
      `SELECT c.category_id, c.name, count(*) FILTER (WHERE t.is_completed)::int AS completed, count(*)::int AS total
       FROM tasks t JOIN categories c ON c.category_id = t.category_id
       WHERE t.user_id = $1 AND ((t.is_completed AND t.completed_at >= $2 AND t.completed_at <= $3)
                                 OR (NOT t.is_completed AND t.due_at >= $2 AND t.due_at <= $3))
       GROUP BY c.category_id ORDER BY count(*) DESC, lower(c.name)`,
      [userId, from, to],
    ),
  ]);

  const t = totals.rows[0]!;
  return {
    period,
    from: from.toISOString(),
    to: to.toISOString(),
    totals: {
      completed: t.completed,
      previousCompleted: t.previous,
      deferred: t.deferred,
      averageLeadHours: t.lead === null ? null : Math.round(t.lead * 10) / 10,
    },
    days: perDay.rows.map((d) => ({ date: d.day, completed: d.completed })),
    categories: categories.rows.map((c) => ({
      id: c.category_id,
      name: c.name,
      completed: c.completed,
      total: c.total,
      rate: c.completed / c.total,
    })),
    enoughHistory: enough,
  };
}
