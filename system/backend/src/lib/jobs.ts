import { reportError } from "./report-error.js";

const STOP_TIMEOUT_MS = 10_000;

export function startJob(
  name: string,
  intervalMs: number,
  run: (signal: AbortSignal) => Promise<unknown>,
  stopTimeoutMs = STOP_TIMEOUT_MS,
): () => Promise<void> {
  const stopping = new AbortController();
  let current: Promise<unknown> | null = null;
  const tick = () => {
    current ??= Promise.resolve()
      .then(() => run(stopping.signal))
      .catch((error: unknown) => reportError(`${name} failed`, error))
      .finally(() => {
        current = null;
      });
  };
  tick();
  const handle = setInterval(tick, intervalMs);
  return async () => {
    clearInterval(handle);
    stopping.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([current, new Promise((resolve) => (timer = setTimeout(resolve, stopTimeoutMs)))]);
    clearTimeout(timer);
  };
}
