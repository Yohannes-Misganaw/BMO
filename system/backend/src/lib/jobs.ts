import { reportError } from "./report-error.js";

const STOP_TIMEOUT_MS = 10_000;

export function startJob(
  name: string,
  intervalMs: number,
  run: () => Promise<unknown>,
  stopTimeoutMs = STOP_TIMEOUT_MS,
): () => Promise<void> {
  let current: Promise<unknown> | null = null;
  const tick = () => {
    current ??= Promise.resolve()
      .then(run)
      .catch((error: unknown) => reportError(`${name} failed`, error))
      .finally(() => {
        current = null;
      });
  };
  tick();
  const handle = setInterval(tick, intervalMs);
  return async () => {
    clearInterval(handle);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([current, new Promise((resolve) => (timer = setTimeout(resolve, stopTimeoutMs)))]);
    clearTimeout(timer);
  };
}
