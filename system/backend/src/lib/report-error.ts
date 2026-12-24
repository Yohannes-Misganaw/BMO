import { type Db, withTransaction } from "../db/pool.js";

export const ERROR_RETENTION_DAYS = 30;
const MAX_MESSAGE = 500;
const DATA_EXCEPTION_CLASS = "22";

let store: Db | null = null;

export function storeErrorsIn(db: Db | null): void {
  store = db;
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error";
  const code = (error as { code?: unknown }).code;
  const message =
    typeof code === "string" && code.startsWith(DATA_EXCEPTION_CLASS)
      ? `Database rejected a value (${code})`
      : `${error.name}: ${error.message}`;
  return message.replaceAll("\0", "").slice(0, MAX_MESSAGE);
}

export function reportError(source: string, error: unknown, subject?: string): void {
  console.error(...[source, subject, error].filter((part) => part !== undefined));
  if (!store) return;
  void record(store, source, describeError(error)).catch((failure: unknown) =>
    console.error("Could not store an error log entry", failure),
  );
}

async function record(db: Db, source: string, message: string): Promise<void> {
  await withTransaction(db, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`taps.error:${source}:${message}`]);
    await tx.query(
      `WITH repeated AS (
         UPDATE error_logs SET occurrences = occurrences + 1, last_at = now()
         WHERE error_id = (SELECT error_id FROM error_logs
                           WHERE source = $1::text AND message = $2::text AND last_at > now() - interval '1 hour'
                           ORDER BY last_at DESC LIMIT 1)
         RETURNING 1
       )
       INSERT INTO error_logs (source, message) SELECT $1::text, $2::text WHERE NOT EXISTS (SELECT 1 FROM repeated)`,
      [source, message],
    );
  });
}
