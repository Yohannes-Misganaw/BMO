import type { Recurrence } from "./types";

const dateTime = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const longDate = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric" });

export function formatDate(iso: string): string {
  return longDate.format(new Date(iso));
}

export function formatDue(iso: string | null): string | null {
  return iso ? dateTime.format(new Date(iso)) : null;
}

const timeOnly = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayAndTime = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
const dateAndTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const formatTime = (iso: string): string => timeOnly.format(new Date(iso));

export function formatShortDue(iso: string, now = Date.now()): string {
  const due = new Date(iso);
  if (due.toDateString() === new Date(now).toDateString()) return `Today ${timeOnly.format(due)}`;
  return (Math.abs(due.getTime() - now) < 6 * 86_400_000 ? dayAndTime : dateAndTime).format(due);
}

export function isOverdue(iso: string | null, completed: boolean): boolean {
  return !completed && iso !== null && new Date(iso).getTime() < Date.now();
}

export function formatMinutes(minutes: number | null): string | null {
  if (!minutes) return null;
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}`;
}

export function priorityLevel(score: number): { label: string; tone: "red" | "amber" | "plain" } {
  if (score >= 70) return { label: "High", tone: "red" };
  if (score >= 40) return { label: "Medium", tone: "amber" };
  return { label: "Low", tone: "plain" };
}

export const IMPORTANCE_LABELS = ["Trivial", "Low", "Normal", "High", "Critical"];

export function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInputValue(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

const UNIT_WORDS = { day: ["Daily", "days"], week: ["Weekly", "weeks"], month: ["Monthly", "months"] } as const;

export function recurrenceLabel(rule: Recurrence | null): string | null {
  if (!rule) return null;
  const [single, plural] = UNIT_WORDS[rule.unit];
  return rule.interval === 1 ? single : `Every ${rule.interval} ${plural}`;
}

const BROWSERS: [RegExp, string][] = [
  [/Edg(iOS|A)?\//, "Edge"],
  [/(Firefox|FxiOS)\//, "Firefox"],
  [/(Chrome|CriOS)\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/Android/, "Android"],
  [/iPhone|iPad/, "iOS"],
  [/Windows/, "Windows"],
  [/Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const match = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(userAgent))?.[1];
  const app = /^(BMO|TaPS)\//.test(userAgent) ? "BMO app" : match(BROWSERS);
  const system = match(SYSTEMS);
  if (!app) return userAgent.slice(0, 60);
  return system ? `${app} on ${system}` : app;
}

export function formatLead(hours: number | null): string {
  if (hours === null) return "–";
  if (hours < 1) return "Under 1 h";
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}
