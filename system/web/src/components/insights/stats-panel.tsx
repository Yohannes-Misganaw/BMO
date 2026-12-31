"use client";

import { CheckmarkCircle02Icon, HourglassIcon, RepeatIcon } from "@hugeicons/core-free-icons";
import { Meter, Panel, Tile } from "@/components/ui";
import { formatDue, formatLead } from "@/lib/format";
import type { Stats, StatsPeriod } from "@/lib/types";
import { DailyBars } from "./daily-bars";

export const PERIOD_DAYS: Record<StatsPeriod, number> = { week: 7, month: 30 };
const TICKS = 28;

function comparison({ period, totals }: Stats): string {
  const change = totals.completed - totals.previousCompleted;
  const before = `the ${PERIOD_DAYS[period]} days before`;
  if (change === 0) return `Same as ${before}`;
  return `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than ${before}`;
}

function CompletedShare({ stats }: { stats: Stats }) {
  const { completed, previousCompleted } = stats.totals;
  const max = Math.max(1, completed, previousCompleted);
  const width = (count: number) => Math.max(4, (count / max) * 200);
  return (
    <svg viewBox="0 0 200 50" role="img" aria-label={`${completed} in this period, ${previousCompleted} in the one before`}>
      <rect y="4" width={width(previousCompleted)} height="18" rx="7" className="fill-white/45" />
      <rect y="30" width={width(completed)} height="18" rx="7" className="fill-white" />
    </svg>
  );
}

function DeferredShare({ stats }: { stats: Stats }) {
  const { completed, deferred } = stats.totals;
  const total = completed + deferred;
  const lit = total === 0 ? 0 : total <= TICKS ? deferred : Math.max(deferred ? 1 : 0, Math.round((deferred / total) * TICKS));
  return (
    <svg viewBox="0 0 200 50" role="img" aria-label={`${deferred} deferred next to ${completed} completed`} strokeWidth="4" strokeLinecap="round">
      {Array.from({ length: Math.min(TICKS, total) }, (_, index) => (
        <path key={index} d={`M${4 + index * 7.1} 48V10`} className={index < lit ? "stroke-white" : "stroke-white/35"} />
      ))}
    </svg>
  );
}

function LeadLine() {
  return (
    <svg viewBox="0 0 200 50" aria-hidden strokeLinecap="round">
      <path d="M12 36H188" strokeWidth="8" className="stroke-white" />
      <circle cx="12" cy="36" r="9" className="fill-white" />
      <circle cx="188" cy="36" r="9" className="fill-white" />
      <g className="fill-white text-[12px] font-semibold max-xl:hidden">
        <text x="3" y="16">
          Added
        </text>
        <text x="197" y="16" textAnchor="end">
          Finished
        </text>
      </g>
    </svg>
  );
}

export function StatsPanels({ stats, savedAt, stale }: { stats: Stats; savedAt: string | null; stale: boolean }) {
  const { totals } = stats;
  return (
    <div className={`flex min-w-0 flex-col gap-5 ${stale ? "opacity-60" : ""}`} aria-busy={stale}>
      {savedAt && <p className="rounded-md bg-amber-soft px-5 py-3.5">You are offline. These numbers are from {formatDue(savedAt)}.</p>}
      {!stats.enoughHistory && (
        <p className="rounded-md bg-mist px-5 py-3.5">
          You have less than a week of history. These numbers get more useful as you keep using BMO.
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-3">
        <Tile tone="emerald" icon={CheckmarkCircle02Icon} label="Completed" value={totals.completed} detail={comparison(stats)}>
          <CompletedShare stats={stats} />
        </Tile>
        <Tile tone="magenta" icon={RepeatIcon} label="Deferred" value={totals.deferred} detail="Moved to a later date">
          <DeferredShare stats={stats} />
        </Tile>
        <Tile tone="cobalt" icon={HourglassIcon} label="Average lead time" value={formatLead(totals.averageLeadHours)} detail="From adding to finishing">
          <LeadLine />
        </Tile>
      </div>
      <div className="grid flex-1 gap-5 md:grid-cols-[5fr_3fr]">
        <Panel title="Completed per day" description={`The last ${PERIOD_DAYS[stats.period]} days`}>
          <DailyBars
            days={stats.days.map((d) => ({ date: d.date, count: d.completed }))}
            label="Completed tasks per day"
            column="Completed"
            noun="task"
          />
        </Panel>
        <Panel title="Completion rate" description="Finished out of finished or due">
          {stats.categories.length === 0 ? (
            <p className="text-ink-2">Nothing was finished or due in this period.</p>
          ) : (
            <ul className="space-y-5">
              {stats.categories.map((c) => (
                <li key={c.id}>
                  <p className="mb-2 flex justify-between gap-3 font-semibold">
                    <span className="min-w-0 truncate">{c.name}</span>
                    <span className="shrink-0 font-mono font-normal">{Math.round(c.rate * 100)}%</span>
                  </p>
                  <Meter ratio={c.rate} />
                  <p className="mt-1.5 text-sm text-ink-2">
                    {c.completed} of {c.total}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
