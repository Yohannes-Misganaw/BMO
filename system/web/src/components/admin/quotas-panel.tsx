"use client";

import { useState } from "react";
import { failure, LabeledInput, Panel, primaryButton, type Status, StatusLine, success } from "@/components/ui";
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
          <div key={group}>
            <LabeledInput
              label={QUOTA_LABELS[group].name}
              type="number"
              required
              min={0}
              max={MAX_LIMIT}
              step={1}
              value={values[group]}
              onChange={(e) => setValues({ ...values, [group]: e.target.value })}
              className="w-full"
            />
            <p className="mt-1 text-xs text-slate-600">{QUOTA_LABELS[group].detail}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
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
    <div className="space-y-6">
      <Panel
        title="Daily limits per user"
        description="Past a limit, that AI feature falls back to rules or manual entry until the user's next day."
      >
        <LimitsForm limits={data.limits} onSaved={setData} />
      </Panel>
      <Panel title="Near or at a limit today" description="Users who have used at least 80% of a daily limit.">
        {!data.hasUsage && (
          <p className="text-sm text-slate-600">No AI usage yet. Numbers appear here once people start using TaPS.</p>
        )}
        {data.hasUsage && data.users.length === 0 && (
          <p className="text-sm text-slate-600">Nobody is close to a limit right now.</p>
        )}
        {data.users.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-600">
                <tr>
                  <th className="py-1.5 font-medium">User</th>
                  <th className="py-1.5 font-medium">Feature</th>
                  <th className="py-1.5 text-right font-medium">Used</th>
                  <th className="py-1.5 pl-6 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={`${u.userId}:${u.group}`} className="border-t border-slate-100 text-slate-800">
                    <td className="py-2">{u.username}</td>
                    <td className="py-2">{QUOTA_LABELS[u.group].name}</td>
                    <td className="py-2 text-right tabular-nums">
                      {u.used} of {u.limit}
                    </td>
                    <td className={`py-2 pl-6 ${u.status === "reached" ? "font-medium text-rose-700" : "text-amber-800"}`}>
                      {u.status === "reached" ? "Limit reached" : "Close"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
