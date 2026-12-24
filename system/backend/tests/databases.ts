import { availableParallelism } from "node:os";

export const MAX_WORKERS = Math.min(6, availableParallelism());

export function baseDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? "postgres://taps:taps_dev_password@127.0.0.1:55432/taps_test";
}

export function workerDatabaseUrl(baseUrl: string, poolId: string): string {
  const url = new URL(baseUrl);
  url.pathname = `${url.pathname}_w${poolId}`;
  url.searchParams.set("options", "-c synchronous_commit=off");
  return url.toString();
}
