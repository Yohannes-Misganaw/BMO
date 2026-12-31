"use client";

import { Layers01Icon, ReloadIcon, SecurityCheckIcon, UserIcon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Icon, type IconShape } from "@/components/icon";
import { DailyBars } from "@/components/insights/daily-bars";
import { Badge, cardClass, Panel, smallButton, Tile, type TileTone } from "@/components/ui";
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

const OPERATION_COLORS = ["bg-emerald-deep", "bg-magenta", "bg-cobalt", "bg-amber", "bg-ink"];

function Missing({ what }: { what: string }) {
  return <p className="text-amber-deep">{what} could not be loaded. The other figures are up to date.</p>;
}

function Service({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <li className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5">
      <span className="font-semibold">{name}</span>
      {children}
    </li>
  );
}

function ShareBar({ part, total, lime = false }: { part: number; total: number; lime?: boolean }) {
  const end = 5 + (total ? part / total : 0) * 190;
  return (
    <svg viewBox="0 0 200 36" role="img" aria-label={`${part} of ${total} accounts`} strokeWidth="10" strokeLinecap="round">
      <path d="M5 26H195" className="stroke-white/35" />
      {part > 0 && <path d={`M5 26H${end}`} className={lime ? "stroke-lime" : "stroke-white"} />}
    </svg>
  );
}

function Figure({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return (
    <div className="min-w-0 text-sm text-ink-2">
      <p className="font-semibold">{label}</p>
      <p className="my-1 font-mono text-[1.75rem] leading-tight tracking-tight break-words text-ink">{value}</p>
      {detail && <p>{detail}</p>}
    </div>
  );
}

function OperationsToday({ operations }: { operations: { operation: string; calls: number }[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Calls today by feature</h3>
      <div aria-hidden className="flex h-3.5 gap-1">
        {operations.map((o, index) => (
          <span key={o.operation} className={`rounded-full ${OPERATION_COLORS[index % OPERATION_COLORS.length]}`} style={{ flex: o.calls }} />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
        {operations.map((o, index) => (
          <li key={o.operation} className="flex items-center gap-1.75">
            <span aria-hidden className={`size-2.25 rounded-[3px] ${OPERATION_COLORS[index % OPERATION_COLORS.length]}`} />
            {OPERATIONS[o.operation] ?? o.operation} {o.calls}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Errors() {
  const [offset, setOffset] = useState(0);
  const { data, error } = useAdminData<{ errors: LoggedError[]; hasMore: boolean }>(`/errors?limit=${PAGE}&offset=${offset}`);
  return (
    <Panel title="Recent errors" description="Kept for 30 days, repeats within an hour are grouped">
      <LoadState error={error} loading={!data} />
      {data?.errors.length === 0 && <p className="text-ink-2">No errors recorded.</p>}
      {data && data.errors.length > 0 && (
        <ul className="max-h-120 space-y-2.5 overflow-y-auto" tabIndex={0} aria-label="Recent errors">
          {data.errors.map((e) => (
            <li key={e.id} className={`text-sm ${cardClass}`}>
              <div className="flex flex-wrap justify-between gap-x-4">
                <span className="font-semibold">{e.source}</span>
                <span className="font-mono text-xs text-ink-2">
                  {e.occurrences > 1 && `${e.occurrences} times, last `}
                  {formatDue(e.lastAt)}
                </span>
              </div>
              <p className="mt-1 break-words text-ink-2">{e.message}</p>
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
  const tiles: { tone: TileTone; icon: IconShape; label: string; value: number; detail: string; href?: string }[] = users
    ? [
        { tone: "emerald", icon: UserIcon, label: "Active today", value: users.activeToday, detail: "In the last 24 hours" },
        { tone: "cobalt", icon: UserMultipleIcon, label: "Active this week", value: users.activeThisWeek, detail: "In the last 7 days" },
        { tone: "night", icon: Layers01Icon, label: "All accounts", value: users.total, detail: "See users", href: "/admin/users" },
        { tone: "magenta", icon: SecurityCheckIcon, label: "Suspended", value: users.suspended, detail: "Cannot sign in" },
      ]
    : [];

  return (
    <>
      <LoadState error={error} loading={false} />
      {users ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((tile) => (
            <Tile key={tile.label} {...tile}>
              <ShareBar part={tile.value} total={users.total} lime={tile.tone === "night"} />
            </Tile>
          ))}
        </div>
      ) : (
        <Panel title="Users">
          <Missing what="User numbers" />
        </Panel>
      )}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[7fr_5fr]">
        <Panel title="AI usage" description="Days are counted in UTC">
          {aiUsage && today ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Figure label="Calls today" value={today.calls.toLocaleString()} detail={`${today.providerCalls} reached OpenAI`} />
                <Figure label="Cost today" value={usd.format(today.cost)} detail={`${today.tokens.toLocaleString()} tokens`} />
                <Figure label="Calls, 14 days" value={total((d) => d.calls).toLocaleString()} />
                <Figure
                  label="Cost, 14 days"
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
              {aiUsage.operationsToday.length > 0 && <OperationsToday operations={aiUsage.operationsToday} />}
              <p className="text-sm text-ink-2">
                Estimated cost, from the tokens OpenAI reported, at {usd.format(aiUsage.prices.inputPerMillion)} per million input and{" "}
                {usd.format(aiUsage.prices.outputPerMillion)} per million output tokens.
              </p>
            </>
          ) : (
            <Missing what="AI usage" />
          )}
        </Panel>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel
            title="Services"
            actions={
              <button type="button" className={smallButton} onClick={reload}>
                <Icon icon={ReloadIcon} size={15} aria-hidden />
                Refresh
              </button>
            }
          >
            <ul className="divide-y divide-line">
              {uptime ? (
                <>
                  <Service name="Backend and database">
                    <Badge tone="mint">Running since {formatDue(uptime.startedAt)}</Badge>
                  </Service>
                  {uptime.availability && (
                    <Service name={`Uptime since ${formatDate(uptime.availability.since)}`}>
                      <span className={`font-mono text-sm ${uptime.availability.ratio >= 0.99 ? "" : "text-red-deep"}`}>
                        {percent.format(uptime.availability.ratio)}
                      </span>
                    </Service>
                  )}
                </>
              ) : (
                <li className="py-2">
                  <Missing what="Uptime" />
                </li>
              )}
              <Service name="AI service">
                <Badge tone={aiService.up ? "mint" : "red"}>{aiService.up ? "Running" : "Not responding"}</Badge>
              </Service>
              {aiService.up && (
                <Service name="OpenAI">
                  <Badge tone={aiService.llm ? "mint" : "amber"}>
                    {aiService.llm ? "Key configured" : "No key, using built-in rules"}
                  </Badge>
                </Service>
              )}
            </ul>
          </Panel>
          <Errors />
        </div>
      </div>
    </>
  );
}
