import { availableParallelism } from "node:os";

export const MAX_WORKERS = Math.min(6, availableParallelism());

export function baseDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? "postgres://taps:taps_dev_password@127.0.0.1:55432/taps_test";
}

export function workerDatabaseUrl(baseUrl: string, poolId: string): string {
  const url = new URL(baseUrl);
  url.pathname = `${url.pathname}_w${poolId}`;
  const options = url.searchParams.get("options");
  url.searchParams.set("options", [options, "-c synchronous_commit=off"].filter(Boolean).join(" "));
  return url.toString();
}
