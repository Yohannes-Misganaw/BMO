"use client";

import { useState } from "react";
import { Badge, cardClass, failure, LabeledInput, Meter, Panel, primaryButton, type Status, StatusLine, success } from "@/components/ui";
import { adminApi, type AdminQuotas, QUOTA_LABELS, type QuotaGroup, useAdminData } from "@/lib/admin";
import { LoadState } from "./admin-page";

const GROUPS = Object.keys(QUOTA_LABELS) as QuotaGroup[];
const MAX_LIMIT = 10_000;

function LimitsForm({ limits, onSaved }: { limits: AdminQuotas["limits"]; onSaved: (quotas: AdminQuotas) => void }) {
  const [values, setValues] = useState<Record<QuotaGroup, string>>({
    parse: String(limits.parse),
    recommend: String(limits.recommend),
    reminders: String(limits.reminders),
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const body = Object.fromEntries(GROUPS.map((g) => [g, Number(values[g])]));
      onSaved(await adminApi<AdminQuotas>("/quotas", { method: "PATCH", body: JSON.stringify(body) }));
      setStatus(success("Limits saved. They apply from now on."));
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {GROUPS.map((group) => (
          <div key={group} className="rounded-md bg-surface p-4.5">
            <LabeledInput
              label={QUOTA_LABELS[group].name}
              note={QUOTA_LABELS[group].detail}
              type="number"
              required
              min={0}
              max={MAX_LIMIT}
              step={1}
              value={values[group]}
              onChange={(e) => setValues({ ...values, [group]: e.target.value })}
              className="font-mono"
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={busy} className={primaryButton}>
          Save limits
        </button>
        <StatusLine status={status} />
      </div>
    </form>
  );
}

export function QuotasPanel() {
  const { data, error, setData } = useAdminData<AdminQuotas>("/quotas");
  if (!data) return <LoadState error={error} loading />;
  return (
    <>
      <Panel
        title="Daily limits per user"
        description="Past a limit, that AI feature falls back to rules or manual entry until the user's next day"
      >
        <LimitsForm limits={data.limits} onSaved={setData} />
      </Panel>
      <Panel title="Near or at a limit today" description="People who have used at least 80% of a daily limit">
        {data.users.length === 0 && (
          <p className="text-ink-2">
            {data.hasUsage
              ? "Nobody is close to a limit right now."
              : "No AI usage yet. Numbers appear here once people start using TaPS."}
          </p>
        )}
        {data.users.length > 0 && (
          <ul className="space-y-2.5">
            {data.users.map((u) => (
              <li
                key={`${u.userId}:${u.group}`}
                className={`grid grid-cols-[1fr_auto] items-center gap-x-5 gap-y-2 md:grid-cols-[9rem_8rem_1fr_6.5rem_8.5rem] ${cardClass}`}
              >
                <span className="min-w-0 font-semibold break-words">
                  <span className="sr-only">User: </span>
                  {u.username}
                </span>
                <span className="text-ink-2">
                  <span className="sr-only">Feature: </span>
                  {QUOTA_LABELS[u.group].name}
                </span>
                <div className="col-span-full md:col-auto">
                  <Meter ratio={u.limit ? u.used / u.limit : 1} tone={u.status === "reached" ? "red" : "amber"} />
                </div>
                <span className="font-mono text-sm md:text-right">
                  <span className="sr-only">Used: </span>
                  {u.used} of {u.limit}
                </span>
                <span className="justify-self-end">
                  <span className="sr-only">Status: </span>
                  <Badge tone={u.status === "reached" ? "red" : "amber"}>{u.status === "reached" ? "Limit reached" : "Close"}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
