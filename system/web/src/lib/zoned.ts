const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClock(at: number, timezone: string): number {
  let format = formatters.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timezone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year!, parts.month! - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function instantOf(localMidnight: number, timezone: string): number {
  const offsetNear = (at: number) => wallClock(at, timezone) - Math.floor(at / 1000) * 1000;
  const first = localMidnight - offsetNear(localMidnight);
  const second = localMidnight - offsetNear(first);
  return wallClock(second, timezone) < localMidnight ? Math.max(first, second) : second;
}

export function startOfDay(now: number, timezone: string, daysAhead: number): number {
  const local = new Date(wallClock(now, timezone));
  return instantOf(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + daysAhead), timezone);
}

export function startOfDate(date: string, timezone: string, daysAhead = 0): number {
  const [year, month, day] = date.split("-").map(Number);
  return instantOf(Date.UTC(year!, month! - 1, day! + daysAhead), timezone);
}
