"use client";

import { useEffect, useState } from "react";
import { Panel, Tile } from "@/components/ui";
import { cachedApi } from "@/lib/cached";
import { formatDue, formatLead } from "@/lib/format";
import type { Stats, StatsPeriod } from "@/lib/types";
import { DailyBars } from "./daily-bars";

const PERIODS: { id: StatsPeriod; label: string }[] = [
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "Last 30 days" },
];

function comparison(stats: Stats): string {
  const change = stats.totals.completed - stats.totals.previousCompleted;
  const before = stats.period === "week" ? "the 7 days before" : "the 30 days before";
  if (change === 0) return `Same as ${before}`;
  return `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than ${before}`;
}

export function StatsPanel() {
  const [period, setPeriod] = useState<StatsPeriod>("week");
  const [stats, setStats] = useState<Stats | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    cachedApi<{ stats: Stats }>(`/api/insights/stats?period=${period}`)
      .then((res) => {
        if (!active) return;
        setStats(res.data.stats);
        setSavedAt(res.savedAt);
        setError(null);
      })
      .catch((err: Error) => {
        if (!active) return;
        setStats(null);
        setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [period]);

  return (
    <Panel title="Your progress">
      <div role="group" aria-label="Period" className="mb-4 flex w-fit gap-1 rounded-xl bg-slate-200/60 p-1">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={period === p.id}
            onClick={() => setPeriod(p.id)}
            className={`rounded-lg px-3 py-1 text-sm font-medium ${
              period === p.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mb-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      {!stats && !error && <p className="text-sm text-slate-500">Loading statistics…</p>}
      {stats && (
        <div className={`space-y-6 ${stats.period === period ? "" : "opacity-60"}`}>
          {savedAt && <p className="text-sm text-amber-800">Offline. These numbers are from {formatDue(savedAt)}.</p>}
          {!stats.enoughHistory && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">
              You have less than a week of history. These numbers get more useful as you keep using TaPS.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Tile label="Completed" value={stats.totals.completed} detail={comparison(stats)} />
            <Tile label="Deferred" value={stats.totals.deferred} detail="Moved to a later date" />
            <Tile label="Average lead time" value={formatLead(stats.totals.averageLeadHours)} detail="From creation to completion" />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-medium text-slate-900">Completed per day</h3>
            <DailyBars
              days={stats.days.map((d) => ({ date: d.date, count: d.completed }))}
              label="Completed tasks per day"
              column="Completed"
              noun="task"
            />
          </div>
          <div>
            <h3 className="text-sm font-medium text-slate-900">Completion rate by category</h3>
            <p className="text-xs text-slate-500">Finished tasks out of those finished or due in this period</p>
            {stats.categories.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">Nothing was finished or due in this period.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {stats.categories.map((c) => (
                  <li key={c.id}>
                    <div className="flex justify-between gap-3 text-sm text-slate-700">
                      <span className="min-w-0 truncate">{c.name}</span>
                      <span className="shrink-0 tabular-nums">
                        {Math.round(c.rate * 100)}% ({c.completed} of {c.total})
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-indigo-100" aria-hidden>
                      <div className="h-full rounded-full bg-indigo-600" style={{ width: `${c.rate * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}
