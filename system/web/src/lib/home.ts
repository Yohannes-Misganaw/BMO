import { formatMinutes } from "./format";
import type { Task } from "./types";
import { startOfDay } from "./zoned";

export type DayCount = { at: number; count: number };
export type HomeNote = { tone: "magenta" | "emerald" | "cobalt"; text: string };

const DAY_MS = 86_400_000;
const UNKNOWN_TASK_MINUTES = 30;

export const plannedMinutes = (task: Task): number => task.estimatedMinutes ?? UNKNOWN_TASK_MINUTES;

export function greeting(now: number, timezone: string): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: timezone }).format(now));
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

function countDays(times: (string | null)[], now: number, timezone: string, first: number, length: number): DayCount[] {
  const starts = Array.from({ length: length + 1 }, (_, index) => startOfDay(now, timezone, first + index));
  const counts = starts.slice(0, length).map((at) => ({ at, count: 0 }));
  for (const iso of times) {
    if (!iso) continue;
    const at = new Date(iso).getTime();
    const day = starts.findIndex((start, index) => index < length && at >= start && at < starts[index + 1]!);
    if (day >= 0) counts[day]!.count += 1;
  }
  return counts;
}

export function doneByDay(tasks: Iterable<Task>, now: number, timezone: string, length: number): DayCount[] {
  return countDays([...tasks].map((t) => (t.isCompleted ? t.completedAt : null)), now, timezone, 1 - length, length);
}

export function dueByDay(tasks: Iterable<Task>, now: number, timezone: string, length: number): DayCount[] {
  return countDays([...tasks].map((t) => (t.isCompleted ? null : t.dueAt)), now, timezone, 0, length);
}

export function dueWithinDays(tasks: Task[], now: number, timezone: string, length: number): Task[] {
  const end = startOfDay(now, timezone, length);
  return tasks.filter((t) => t.dueAt !== null && new Date(t.dueAt).getTime() < end);
}

export function pastDay(at: number, now: number, timezone: string): string {
  if (at >= startOfDay(now, timezone, 0)) return "earlier today";
  if (at >= startOfDay(now, timezone, -1)) return "yesterday";
  const recent = at >= startOfDay(now, timezone, -6);
  return new Intl.DateTimeFormat(undefined, {
    ...(recent ? { weekday: "long" } : { month: "long", day: "numeric" }),
    timeZone: timezone,
  }).format(at);
}

export function oldestOverdue(tasks: Iterable<Task>, now: number): number | null {
  const late = [...tasks].filter((t) => !t.isCompleted && t.dueAt).map((t) => new Date(t.dueAt!).getTime());
  const oldest = Math.min(...late);
  return oldest < now ? oldest : null;
}

export function homeNotes({
  overdue,
  oldest,
  plan,
  days,
  now,
  timezone,
}: {
  overdue: number;
  oldest: number | null;
  plan: { plannedMinutes: number; budgetMinutes: number } | null;
  days: DayCount[];
  now: number;
  timezone: string;
}): HomeNote[] {
  const notes: HomeNote[] = [];
  if (overdue > 0 && oldest !== null) {
    const since = pastDay(oldest, now, timezone);
    notes.push({
      tone: "magenta",
      text: overdue === 1 ? `1 task slipped past its date, ${since}` : `${overdue} tasks slipped past their date, the oldest from ${since}`,
    });
  }
  if (plan && plan.plannedMinutes > 0) {
    const [work, focus] = [formatMinutes(plan.plannedMinutes), formatMinutes(plan.budgetMinutes)];
    notes.push(
      plan.plannedMinutes <= plan.budgetMinutes
        ? { tone: "emerald", text: `Your plan fits: ${work} of work in ${focus} of focus time` }
        : { tone: "magenta", text: `Your plan is over: ${work} of work for ${focus} of focus time` },
    );
  }
  const most = Math.max(0, ...days.map((d) => d.count));
  const fullest = days.filter((d) => d.count === most);
  if (most > 1 && fullest.length === 1) {
    const today = fullest[0]!.at <= now;
    const name = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: timezone }).format(fullest[0]!.at + DAY_MS / 2);
    notes.push({ tone: "cobalt", text: `${today ? "Today" : name} is your fullest day this week, with ${most} tasks due` });
  }
  return notes;
}
