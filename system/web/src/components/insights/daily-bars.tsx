"use client";

import { useState } from "react";

const HEIGHT = 190;
const LABEL_SPACE = 24;
const shortDay = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

export function DailyBars({
  days,
  label,
  column,
  noun,
}: {
  days: { date: string; count: number }[];
  label: string;
  column: string;
  noun: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.count));
  const peak = days.findIndex((d) => d.count === max);
  const sparse = days.length > 7;
  const shown = active === null ? null : days[active];

  return (
    <figure>
      <div className="relative" onPointerLeave={() => setActive(null)}>
        <div className="flex border-b border-control" style={{ height: HEIGHT }} role="img" aria-label={label}>
          {days.map((day, index) => {
            const tone = index === days.length - 1 ? "bg-ink" : "bg-cobalt";
            return (
              <div
                key={day.date}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end px-0.5"
                onPointerEnter={() => setActive(index)}
              >
                {index === peak && active === null && <span className="mb-1 font-mono text-xs text-ink-2">{day.count}</span>}
                <div
                  className={`w-full max-w-9 rounded-t-[8px] ${tone} ${active !== null && active !== index ? "opacity-40" : ""}`}
                  style={{ height: (day.count / max) * (HEIGHT - LABEL_SPACE) }}
                />
              </div>
            );
          })}
        </div>
        {shown && active !== null && (
          <p
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 rounded-full bg-ink px-3 py-1 text-xs font-semibold whitespace-nowrap text-white"
            style={{ left: `clamp(4rem, ${((active + 0.5) / days.length) * 100}%, calc(100% - 4rem))` }}
          >
            {fullDay.format(asDate(shown.date))}: {`${shown.count} ${shown.count === 1 ? noun : `${noun}s`}`}
          </p>
        )}
        <div className="flex font-mono text-xs text-ink-2" aria-hidden>
          {days.map((day, index) => (
            <span key={day.date} className="min-w-0 flex-1 pt-1.5 text-center">
              {sparse
                ? index % 7 === 1 && <span className="inline-block w-0 -translate-x-4 whitespace-nowrap">{monthDay.format(asDate(day.date))}</span>
                : shortDay.format(asDate(day.date))}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit rounded-full px-1 font-semibold">Show as a table</summary>
        <div className="mt-2 max-h-72 overflow-y-auto rounded-md bg-surface px-4 py-2" tabIndex={0} role="region" aria-label={`${label}, table`}>
          <table className="w-full text-left">
            <thead className="text-ink-2">
              <tr>
                <th className="py-1 font-semibold">Day</th>
                <th className="py-1 text-right font-semibold">{column}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date} className="border-t border-line">
                  <td className="py-1">{fullDay.format(asDate(day.date))}</td>
                  <td className="py-1 text-right font-mono">{day.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
