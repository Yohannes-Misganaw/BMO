type LocalParts = { year: number; month: number; day: number; weekday: string; shortWeekday: string; monthName: string };

const DAY_MS = 86_400_000;

function localParts(moment: Date, timezone: string): LocalParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "long",
    })
      .formatToParts(moment)
      .map((p) => [p.type, p.value]),
  );
  const shortParts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", month: "short" })
      .formatToParts(moment)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: parts.weekday!,
    shortWeekday: shortParts.weekday!,
    monthName: shortParts.month!,
  };
}

function clock(moment: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" })
    .format(moment)
    .replace(/\s/g, " ");
}

function calendarDays(from: LocalParts, to: LocalParts): number {
  return Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / DAY_MS);
}

function shortDate(parts: LocalParts, reference: LocalParts): string {
  const year = parts.year !== reference.year ? `, ${parts.year}` : "";
  return `${parts.shortWeekday}, ${parts.monthName} ${parts.day}${year}`;
}

export function duePhrase(due: Date, at: Date, timezone: string): string {
  const dueParts = localParts(due, timezone);
  const atParts = localParts(at, timezone);
  const days = calendarDays(atParts, dueParts);
  const time = clock(due, timezone);
  if (due.getTime() <= at.getTime()) {
    if (days === 0) return `overdue since ${time} today`;
    if (days === -1) return "overdue since yesterday";
    return days > -7 ? `overdue since ${dueParts.weekday}` : `overdue since ${shortDate(dueParts, atParts)}`;
  }
  if (days === 0) return `due today at ${time}`;
  if (days === 1) return `due tomorrow at ${time}`;
  if (days < 7) return `due ${dueParts.weekday} at ${time}`;
  return `due ${shortDate(dueParts, atParts)} at ${time}`;
}

export function reminderMessage(
  title: string,
  due: Date,
  at: Date,
  timezone: string,
  guidance: string | null,
): string {
  const sentence = `“${title}” is ${duePhrase(due, at, timezone)}.`;
  return guidance ? `${sentence} ${guidance}` : sentence;
}
