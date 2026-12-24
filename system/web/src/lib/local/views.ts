import type { Task, TaskView } from "../types";
import { startOfDate, startOfDay } from "../zoned";

export type SortKey = "priority" | "due" | "created" | "title";
export type PriorityLevel = "high" | "medium" | "low";

export type Filters = {
  categoryId: string;
  tag: string;
  priority: PriorityLevel | "";
  dueFrom: string;
  dueTo: string;
  sort: SortKey | "";
  descending: boolean;
};

export const NO_FILTERS: Filters = {
  categoryId: "",
  tag: "",
  priority: "",
  dueFrom: "",
  dueTo: "",
  sort: "",
  descending: false,
};

const PRIORITY_RANGES: Record<PriorityLevel, [number, number]> = { high: [70, 101], medium: [40, 70], low: [0, 40] };

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : null);

function inView(task: Task, view: TaskView, now: number, days: { tomorrow: number; nextWeek: number }): boolean {
  if (view === "completed") return task.isCompleted;
  if (task.isCompleted) return false;
  if (view === "all") return true;
  const due = time(task.dueAt);
  if (due === null) return false;
  if (view === "today") return due < days.tomorrow;
  if (view === "overdue") return due < now;
  return due >= days.tomorrow && due < days.nextWeek;
}

function relevance(task: Task, words: string[]): number {
  const title = task.title.toLowerCase();
  const description = (task.description ?? "").toLowerCase();
  const tags = task.tags.map((t) => t.toLowerCase());
  let score = 0;
  for (const word of words) {
    if (title.split(/\s+/).includes(word)) score += 4;
    else if (title.includes(word)) score += 3;
    else if (tags.some((t) => t.includes(word))) score += 2;
    else if (description.includes(word)) score += 1;
    else return 0;
  }
  return score;
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function compareBy(key: SortKey, descending: boolean): (a: Task, b: Task) => number {
  const direction = descending ? -1 : 1;
  if (key === "title") return (a, b) => direction * collator.compare(a.title, b.title);
  const value = (t: Task) => (key === "priority" ? t.priorityScore : time(key === "due" ? t.dueAt : t.createdAt));
  return (a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return direction * (x - y);
  };
}

const newestFirst = (a: Task, b: Task) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);

export function selectTasks(
  tasks: Iterable<Task>,
  { view, search, filters, timezone, now }: { view: TaskView; search: string; filters: Filters; timezone: string; now: number },
): Task[] {
  const days = { tomorrow: startOfDay(now, timezone, 1), nextWeek: startOfDay(now, timezone, 8) };
  const words = search.toLowerCase().replaceAll("#", " ").split(/\s+/).filter(Boolean);
  const range = filters.priority ? PRIORITY_RANGES[filters.priority] : null;
  const from = filters.dueFrom ? startOfDate(filters.dueFrom, timezone) : null;
  const to = filters.dueTo ? startOfDate(filters.dueTo, timezone, 1) : null;
  const tag = filters.tag.toLowerCase();
  const ranks = new Map<string, number>();

  const chosen: Task[] = [];
  for (const task of tasks) {
    if (!inView(task, view, now, days)) continue;
    if (filters.categoryId && task.categoryId !== filters.categoryId) continue;
    if (tag && !task.tags.some((t) => t.toLowerCase() === tag)) continue;
    if (range && (task.priorityScore < range[0] || task.priorityScore >= range[1])) continue;
    const due = time(task.dueAt);
    if (from !== null && (due === null || due < from)) continue;
    if (to !== null && (due === null || due >= to)) continue;
    if (words.length) {
      const rank = relevance(task, words);
      if (!rank) continue;
      ranks.set(task.id, rank);
    }
    chosen.push(task);
  }

  const byRelevance = (a: Task, b: Task) => (ranks.get(b.id) ?? 0) - (ranks.get(a.id) ?? 0);
  const byCompletion = (a: Task, b: Task) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "");
  const primary = filters.sort
    ? compareBy(filters.sort, filters.descending)
    : words.length
      ? byRelevance
      : view === "completed"
        ? byCompletion
        : compareBy("priority", true);
  return chosen.sort((a, b) => primary(a, b) || newestFirst(a, b));
}

export type TaskGroup = { key: string; label: string; late: boolean; tasks: Task[] };

export function groupTasks(
  tasks: Task[],
  { view, timezone, now }: { view: TaskView; timezone: string; now: number },
): TaskGroup[] {
  if (view === "today") {
    const isLate = (t: Task) => time(t.dueAt)! < now;
    return [
      { key: "overdue", label: "Overdue", late: true, tasks: tasks.filter(isLate) },
      { key: "today", label: "Due today", late: false, tasks: tasks.filter((t) => !isLate(t)) },
    ].filter((group) => group.tasks.length > 0);
  }
  if (view !== "upcoming") return tasks.length ? [{ key: view, label: "", late: false, tasks }] : [];
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: timezone });
  const groups = new Map<string, TaskGroup>();
  for (const task of [...tasks].sort(compareBy("due", false))) {
    const label = weekday.format(new Date(task.dueAt!));
    const group = groups.get(label);
    if (group) group.tasks.push(task);
    else groups.set(label, { key: label, label, late: false, tasks: [task] });
  }
  return [...groups.values()];
}

export function doneSince(tasks: Iterable<Task>, since: number): Task[] {
  return [...tasks]
    .filter((t) => t.isCompleted && (time(t.completedAt) ?? 0) >= since)
    .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!));
}

export function countTasks(tasks: Iterable<Task>, timezone: string, now: number) {
  const today = startOfDay(now, timezone, 0);
  const days = { tomorrow: startOfDay(now, timezone, 1), nextWeek: startOfDay(now, timezone, 8) };
  const counts = { pending: 0, completedToday: 0, overdue: 0, dueToday: 0, upcoming: 0 };
  for (const task of tasks) {
    if (task.isCompleted) {
      if ((time(task.completedAt) ?? 0) >= today) counts.completedToday += 1;
      continue;
    }
    counts.pending += 1;
    if (inView(task, "overdue", now, days)) counts.overdue += 1;
    else if (inView(task, "today", now, days)) counts.dueToday += 1;
    if (inView(task, "upcoming", now, days)) counts.upcoming += 1;
  }
  return counts;
}

export function isAnyDueWithinWeek(tasks: Iterable<Task>, now: number): boolean {
  return [...tasks].some((t) => !t.isCompleted && t.dueAt !== null && new Date(t.dueAt).getTime() < now + 7 * 86_400_000);
}

export function nextDeadlines(tasks: Iterable<Task>, now: number, limit: number): Task[] {
  return [...tasks]
    .filter((t) => !t.isCompleted && (time(t.dueAt) ?? 0) >= now)
    .sort(compareBy("due", false))
    .slice(0, limit);
}

export function tagsByUse(tasks: Iterable<Task>): string[] {
  const uses = new Map<string, { name: string; count: number }>();
  for (const task of tasks) {
    for (const name of task.tags) {
      const known = uses.get(name.toLowerCase());
      if (known) known.count += 1;
      else uses.set(name.toLowerCase(), { name, count: 1 });
    }
  }
  return [...uses.values()].sort((a, b) => b.count - a.count || collator.compare(a.name, b.name)).map((t) => t.name);
}
