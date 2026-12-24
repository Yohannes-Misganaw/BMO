export function startJob(name: string, intervalMs: number, run: () => Promise<unknown>): () => Promise<void> {
  let current: Promise<unknown> | null = null;
  const tick = () => {
    current ??= run()
      .catch((error: unknown) => console.error(`${name} failed`, error))
      .finally(() => {
        current = null;
      });
  };
  tick();
  const handle = setInterval(tick, intervalMs);
  return async () => {
    clearInterval(handle);
    await current;
  };
}
