"use client";

import { useState } from "react";

const HEIGHT = 140;
const shortDay = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const tasks = (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`;

export function DailyBars({ days }: { days: { date: string; completed: number }[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.completed));
  const compact = days.length > 7;
  const shown = active === null ? null : days[active];

  return (
    <figure>
      <div className="relative" onPointerLeave={() => setActive(null)}>
        <div className="flex border-b border-slate-300" style={{ height: HEIGHT }} role="img" aria-label="Completed tasks per day">
          {days.map((day, index) => (
            <div
              key={day.date}
              className="flex h-full flex-1 flex-col items-center justify-end px-px"
              onPointerEnter={() => setActive(index)}
            >
              {day.completed === max && index === days.findIndex((d) => d.completed === max) && active === null && (
                <span className="mb-1 text-xs text-slate-600">{day.completed}</span>
              )}
              <div
                className={`w-full max-w-6 rounded-t bg-indigo-600 ${active !== null && active !== index ? "opacity-40" : ""}`}
                style={{ height: (day.completed / max) * (HEIGHT - 24) }}
              />
            </div>
          ))}
        </div>
        {shown && active !== null && (
          <p
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs text-white"
            style={{ left: `clamp(4rem, ${((active + 0.5) / days.length) * 100}%, calc(100% - 4rem))` }}
          >
            {fullDay.format(asDate(shown.date))}: {tasks(shown.completed)}
          </p>
        )}
        <div className="flex text-xs text-slate-500" aria-hidden>
          {days.map((day, index) => (
            <span key={day.date} className="flex-1 pt-1.5 text-center">
              {compact ? (
                index % 7 === 1 && <span className="inline-block w-0 -translate-x-4 whitespace-nowrap">{monthDay.format(asDate(day.date))}</span>
              ) : (
                shortDay.format(asDate(day.date))
              )}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-3 text-xs text-slate-600">
        <summary className="cursor-pointer">Show as a table</summary>
        <table className="mt-2 w-full max-w-xs text-left">
          <thead>
            <tr>
              <th className="py-0.5 font-medium">Day</th>
              <th className="py-0.5 text-right font-medium">Completed</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {days.map((day) => (
              <tr key={day.date} className="border-t border-slate-100">
                <td className="py-0.5">{fullDay.format(asDate(day.date))}</td>
                <td className="py-0.5 text-right">{day.completed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
