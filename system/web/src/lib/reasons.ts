import { formatMinutes, IMPORTANCE_LABELS } from "./format";

export type Reason = { title: string; text: string };

const HOUR_MS = 3_600_000;

function deadline(dueAt: string | null, now: number): string {
  if (!dueAt) return "No due date, so time does not push it up.";
  const hours = (new Date(dueAt).getTime() - now) / HOUR_MS;
  if (hours <= 0) return "The due date has passed, which pushes it up the most.";
  if (hours < 1.5) return "Due within the hour or so.";
  if (hours < 48) return `Due in ${Math.round(hours)} hours, and it climbs until then.`;
  return `Due in ${Math.round(hours / 24)} days, and it climbs as the day gets closer.`;
}

function importanceText(importance: number): string {
  const label = IMPORTANCE_LABELS[importance - 1]!.toLowerCase();
  if (importance > 3) return `Marked ${label}, which pushes it up.`;
  return importance === 3 ? "Marked normal." : `Marked ${label}, which holds it down.`;
}

function length(dueAt: string | null, estimatedMinutes: number, now: number): string {
  const takes = `It takes about ${formatMinutes(estimatedMinutes)}`;
  if (!dueAt) return `${takes}.`;
  const hoursLeft = (new Date(dueAt).getTime() - now) / HOUR_MS;
  if (hoursLeft <= 0) return `${takes}, and no time is left before its due date.`;
  return estimatedMinutes / 60 / Math.max(hoursLeft, 1) >= 0.125 ? `${takes}, a large part of the time left.` : `${takes}, which fits before it is due.`;
}

export function priorityReasons(
  { dueAt, importance, estimatedMinutes }: { dueAt: string | null; importance: number; estimatedMinutes: number | null },
  now: number,
): Reason[] {
  return [
    { title: "Deadline", text: deadline(dueAt, now) },
    { title: "Importance", text: importanceText(importance) },
    ...(estimatedMinutes ? [{ title: "Length", text: length(dueAt, estimatedMinutes, now) }] : []),
  ];
}
