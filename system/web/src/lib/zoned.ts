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

export function startOfDay(now: number, timezone: string, daysAhead: number): number {
  const local = new Date(wallClock(now, timezone));
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + daysAhead);
  const offsetNear = (at: number) => wallClock(at, timezone) - Math.floor(at / 1000) * 1000;
  const guess = midnight - offsetNear(midnight);
  return midnight - offsetNear(guess);
}
