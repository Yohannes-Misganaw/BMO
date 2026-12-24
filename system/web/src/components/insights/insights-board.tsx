"use client";

import { useEffect, useState } from "react";
import { headingClass, SegmentedChoice } from "@/components/ui";
import { cachedApi } from "@/lib/cached";
import type { Stats, StatsPeriod } from "@/lib/types";
import { PERIOD_DAYS, StatsPanels } from "./stats-panel";
import { WeeklyPanel } from "./weekly-panel";

const PERIODS: { id: StatsPeriod; label: string }[] = [
  { id: "week", label: "7 days" },
  { id: "month", label: "30 days" },
];

export function InsightsBoard() {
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

  const done = stats?.totals.completed ?? 0;
  const heading = stats
    ? `You finished ${done === 0 ? "no" : done} ${done === 1 ? "task" : "tasks"} in ${PERIOD_DAYS[stats.period]} days`
    : "Your insights";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3 px-1">
        <h1 className={headingClass}>{heading}</h1>
        <SegmentedChoice label="Period" options={PERIODS} value={period} onChange={setPeriod} />
      </div>
      <div className="grid min-w-0 flex-1 gap-5 xl:grid-cols-[2fr_1fr]">
        {stats ? (
          <StatsPanels stats={stats} savedAt={savedAt} stale={stats.period !== period} />
        ) : error ? (
          <p role="alert" className="self-start rounded-md bg-red-soft px-5 py-3.5 text-red-deep">
            {error}
          </p>
        ) : (
          <p className="px-1 text-ink-2">Loading statistics…</p>
        )}
        <WeeklyPanel className="xl:self-start" />
      </div>
    </>
  );
}
