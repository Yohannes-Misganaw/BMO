import type { Queryable } from "../../db/pool.js";

export const RECURRENCE_UNITS = ["day", "week", "month"] as const;
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];
export type Recurrence = { unit: RecurrenceUnit; interval: number };
export type StoredRecurrence = Recurrence & { anchorAt: string; anchorIndex: number };

export function anchoredRule(rule: Recurrence, dueAt: Date, occurrenceIndex: number): StoredRecurrence {
  return { unit: rule.unit, interval: rule.interval, anchorAt: dueAt.toISOString(), anchorIndex: occurrenceIndex };
}

export function publicRule(rule: StoredRecurrence | null): Recurrence | null {
  return rule ? { unit: rule.unit, interval: rule.interval } : null;
}

export function sameRule(a: Recurrence | null, b: Recurrence | null): boolean {
  if (!a || !b) return a === b;
  return a.unit === b.unit && a.interval === b.interval;
}

export async function nextOccurrence(
  q: Queryable,
  rule: StoredRecurrence,
  timezone: string,
  minIndex: number,
  now: Date,
): Promise<{ index: number; dueAt: Date }> {
  const result = await q.query<{ idx: number; due: Date }>(
    `WITH p AS (
       SELECT $1::timestamptz AT TIME ZONE $2 AS anchor_local,
              $7::timestamptz AT TIME ZONE $2 AS now_local
     ),
     est AS (
       SELECT CASE WHEN $3 = 'month' THEN
                ((date_part('year', now_local) - date_part('year', anchor_local)) * 12
                  + date_part('month', now_local) - date_part('month', anchor_local))::int / $4::int
              ELSE
                floor(extract(epoch FROM now_local - anchor_local) / 86400.0
                      / ($4::int * CASE WHEN $3 = 'week' THEN 7 ELSE 1 END))::int
              END AS steps
       FROM p
     ),
     start AS (SELECT greatest($5::int, $6::int + est.steps - 1) AS idx FROM est)
     SELECT g.idx, d.due
     FROM p, start, generate_series(start.idx, start.idx + 3) AS g(idx),
     LATERAL (
       SELECT (p.anchor_local + CASE WHEN $3 = 'month'
                 THEN make_interval(months => (g.idx - $6::int) * $4::int)
                 ELSE make_interval(days => (g.idx - $6::int) * $4::int * CASE WHEN $3 = 'week' THEN 7 ELSE 1 END)
               END) AT TIME ZONE $2 AS due
     ) d
     WHERE d.due > $7::timestamptz
     ORDER BY g.idx
     LIMIT 1`,
    [rule.anchorAt, timezone, rule.unit, rule.interval, minIndex, rule.anchorIndex, now.toISOString()],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Could not compute the next occurrence");
  return { index: row.idx, dueAt: row.due };
}
