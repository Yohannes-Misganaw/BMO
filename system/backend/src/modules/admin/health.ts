import type { Db } from "../../db/pool.js";
import { reportError } from "../../lib/report-error.js";
import type { AiClient } from "../ai/client.js";

export type TokenPrices = { inputPerMillion: number; outputPerMillion: number };

const USAGE_DAYS = 14;
const startedAt = new Date();

export async function recordHeartbeat(db: Db): Promise<void> {
  await db.query("INSERT INTO service_heartbeats (minute) VALUES (date_trunc('minute', now())) ON CONFLICT DO NOTHING");
  await db.query("DELETE FROM service_heartbeats WHERE minute < now() - interval '31 days'");
}

async function orNull<T>(name: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    reportError(`Admin metric "${name}" failed`, error);
    return null;
  }
}

async function loadUsers(db: Db) {
  const result = await db.query<{ total: number; day: number; week: number; suspended: number }>(
    `SELECT count(*)::int AS total,
            (count(*) FILTER (WHERE last_active_at > now() - interval '1 day'))::int AS day,
            (count(*) FILTER (WHERE last_active_at > now() - interval '7 days'))::int AS week,
            (count(*) FILTER (WHERE account_status = 'suspended'))::int AS suspended
     FROM users`,
  );
  const row = result.rows[0]!;
  return { total: row.total, activeToday: row.day, activeThisWeek: row.week, suspended: row.suspended };
}

async function loadUptime(db: Db) {
  const result = await db.query<{ first: Date | null; ratio: number | null }>(
    `SELECT min(minute) AS first,
            (count(*) / GREATEST(extract(epoch FROM date_trunc('minute', now()) - min(minute)) / 60 + 1, 1))::float AS ratio
     FROM service_heartbeats WHERE minute > now() - interval '30 days'`,
  );
  const { first, ratio } = result.rows[0]!;
  return {
    startedAt: startedAt.toISOString(),
    availability: first && ratio !== null ? { since: first.toISOString(), ratio: Math.min(1, ratio) } : null,
  };
}

async function loadAiUsage(db: Db, prices: TokenPrices) {
  const [days, operations] = await Promise.all([
    db.query<{ day: string; calls: number; provider_calls: number; prompt: string; completion: string }>(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              (SELECT count(*)::int FROM ai_usage_log l
               WHERE l.created_at >= d.day AT TIME ZONE 'UTC'
                 AND l.created_at < (d.day + interval '1 day') AT TIME ZONE 'UTC') AS calls,
              p.calls AS provider_calls, p.prompt, p.completion
       FROM generate_series((now() AT TIME ZONE 'UTC')::date - ($1::int - 1), (now() AT TIME ZONE 'UTC')::date,
                            interval '1 day') AS d(day)
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS calls, COALESCE(sum(prompt_tokens), 0) AS prompt,
                COALESCE(sum(completion_tokens), 0) AS completion
         FROM ai_provider_calls c
         WHERE c.created_at >= d.day AT TIME ZONE 'UTC'
           AND c.created_at < (d.day + interval '1 day') AT TIME ZONE 'UTC') p
       ORDER BY d.day`,
      [USAGE_DAYS],
    ),
    db.query<{ operation: string; calls: number }>(
      `SELECT operation, count(*)::int AS calls FROM ai_usage_log
       WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
       GROUP BY operation ORDER BY count(*) DESC, operation`,
    ),
  ]);
  const cost = (prompt: number, completion: number) =>
    (prompt * prices.inputPerMillion + completion * prices.outputPerMillion) / 1_000_000;
  return {
    days: days.rows.map((d) => ({
      date: d.day,
      calls: d.calls,
      providerCalls: d.provider_calls,
      tokens: Number(d.prompt) + Number(d.completion),
      cost: cost(Number(d.prompt), Number(d.completion)),
    })),
    operationsToday: operations.rows,
    prices,
  };
}

export async function loadOverview(db: Db, ai: AiClient, prices: TokenPrices) {
  const [users, uptime, aiUsage, aiService] = await Promise.all([
    orNull("users", () => loadUsers(db)),
    orNull("uptime", () => loadUptime(db)),
    orNull("AI usage", () => loadAiUsage(db, prices)),
    ai.health(),
  ]);
  return { users, uptime, aiUsage, aiService: aiService ? { up: true, ...aiService } : { up: false, llm: false } };
}

export async function listErrors(db: Db, limit: number, offset: number) {
  const rows = await db.query<{
    error_id: string;
    source: string;
    message: string;
    occurrences: number;
    first_at: Date;
    last_at: Date;
  }>("SELECT * FROM error_logs ORDER BY last_at DESC, error_id LIMIT $1 OFFSET $2", [limit + 1, offset]);
  return {
    errors: rows.rows.slice(0, limit).map((r) => ({
      id: r.error_id,
      source: r.source,
      message: r.message,
      occurrences: r.occurrences,
      firstAt: r.first_at.toISOString(),
      lastAt: r.last_at.toISOString(),
    })),
    hasMore: rows.rows.length > limit,
  };
}
