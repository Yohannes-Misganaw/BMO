"use client";

import { useState } from "react";
import { DailyBars } from "@/components/insights/daily-bars";
import { Panel, secondaryButton, Tile } from "@/components/ui";
import { type AdminOverview, type LoggedError, useAdminData } from "@/lib/admin";
import { formatDate, formatDue } from "@/lib/format";
import { LoadState, Pager } from "./admin-page";

const PAGE = 25;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 });

const OPERATIONS: Record<string, string> = {
  parse: "Task entry",
  evaluate: "Re-evaluation",
  recommend: "Daily plans",
  reminders: "Reminders",
  weekly: "Weekly reviews",
};

function Missing({ what }: { what: string }) {
  return <p className="text-sm text-amber-800">{what} could not be loaded. The other figures are up to date.</p>;
}

function ServiceStatus({ name, state, ok }: { name: string; state: string; ok: boolean }) {
  return (
    <li className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="text-slate-800">{name}</span>
      <span className={ok ? "text-emerald-700" : "font-medium text-rose-700"}>{state}</span>
    </li>
  );
}

function Errors() {
  const [offset, setOffset] = useState(0);
  const { data, error } = useAdminData<{ errors: LoggedError[]; hasMore: boolean }>(`/errors?limit=${PAGE}&offset=${offset}`);
  return (
    <Panel title="Recent errors" description="Kept for 30 days. Repeats within an hour are grouped.">
      <LoadState error={error} loading={!data} />
      {data?.errors.length === 0 && <p className="text-sm text-slate-600">No errors recorded.</p>}
      {data && data.errors.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {data.errors.map((e) => (
            <li key={e.id} className="py-2.5 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4">
                <span className="font-medium text-slate-900">{e.source}</span>
                <span className="text-xs text-slate-600">
                  {e.occurrences > 1 && `${e.occurrences} times, last `}
                  {formatDue(e.lastAt)}
                </span>
              </div>
              <p className="break-words text-slate-600">{e.message}</p>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager offset={offset} limit={PAGE} hasMore={data.hasMore} onChange={setOffset} />}
    </Panel>
  );
}

export function OverviewPanels() {
  const { data, error, reload } = useAdminData<AdminOverview>("/overview");
  if (!data) return <LoadState error={error} loading />;

  const { users, uptime, aiUsage, aiService } = data;
  const today = aiUsage?.days.at(-1);
  const total = (pick: (day: { calls: number; cost: number; tokens: number }) => number) =>
    aiUsage?.days.reduce((sum, day) => sum + pick(day), 0) ?? 0;

  return (
    <div className="space-y-6">
      <LoadState error={error} loading={false} />
      <Panel title="Users">
        {users ? (
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="Active today" value={users.activeToday} detail="In the last 24 hours" />
            <Tile label="Active this week" value={users.activeThisWeek} detail="In the last 7 days" />
            <Tile label="All accounts" value={users.total} />
            <Tile label="Suspended" value={users.suspended} />
          </div>
        ) : (
          <Missing what="User numbers" />
        )}
      </Panel>

      <Panel title="Services">
        <ul className="divide-y divide-slate-100">
          {uptime ? (
            <>
              <ServiceStatus name="Backend and database" state={`Running since ${formatDue(uptime.startedAt)}`} ok />
              {uptime.availability && (
                <ServiceStatus
                  name={`Uptime since ${formatDate(uptime.availability.since)}`}
                  state={percent.format(uptime.availability.ratio)}
                  ok={uptime.availability.ratio >= 0.99}
                />
              )}
            </>
          ) : (
            <li className="py-2">
              <Missing what="Uptime" />
            </li>
          )}
          <ServiceStatus name="AI service" state={aiService.up ? "Running" : "Not responding"} ok={aiService.up} />
          {aiService.up && (
            <ServiceStatus
              name="OpenAI"
              state={aiService.llm ? "Key configured" : "No key, using built-in rules"}
              ok={aiService.llm}
            />
          )}
        </ul>
        <button type="button" className={`${secondaryButton} mt-3`} onClick={reload}>
          Refresh
        </button>
      </Panel>

      <Panel title="AI usage" description="Days are counted in UTC.">
        {aiUsage && today ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-4">
              <Tile label="Calls today" value={today.calls} detail={`${today.providerCalls} reached OpenAI`} />
              <Tile
                label="Estimated cost today"
                value={usd.format(today.cost)}
                detail={`${today.tokens.toLocaleString()} tokens`}
              />
              <Tile label="Calls, 14 days" value={total((d) => d.calls)} />
              <Tile
                label="Estimated cost, 14 days"
                value={usd.format(total((d) => d.cost))}
                detail={`${total((d) => d.tokens).toLocaleString()} tokens`}
              />
            </div>
            <DailyBars
              days={aiUsage.days.map((d) => ({ date: d.date, count: d.calls }))}
              label="AI calls per day"
              column="Calls"
              noun="call"
            />
            {aiUsage.operationsToday.length > 0 && (
              <p className="text-sm text-slate-600">
                Today: {aiUsage.operationsToday.map((o) => `${OPERATIONS[o.operation] ?? o.operation} ${o.calls}`).join(", ")}
              </p>
            )}
            <p className="text-xs text-slate-600">
              Cost uses the tokens OpenAI reported, at {usd.format(aiUsage.prices.inputPerMillion)} per million input and{" "}
              {usd.format(aiUsage.prices.outputPerMillion)} per million output tokens.
            </p>
          </div>
        ) : (
          <Missing what="AI usage" />
        )}
      </Panel>
      <Errors />
    </div>
  );
}
