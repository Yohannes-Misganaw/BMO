const HOUR_MS = 60 * 60 * 1000;

export function deadlineOnlyPriority(dueAt: Date | null, now: Date): number {
  if (!dueAt) return 20;
  const hoursLeft = (dueAt.getTime() - now.getTime()) / HOUR_MS;
  if (hoursLeft <= 0) return 100;
  const score = 100 * Math.exp(-hoursLeft / 72);
  return Math.round(Math.max(score, 20) * 100) / 100;
}
