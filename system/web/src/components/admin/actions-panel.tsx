"use client";

import { useState } from "react";
import { Panel } from "@/components/ui";
import { type AdminAction, QUOTA_LABELS, type QuotaGroup, useAdminData } from "@/lib/admin";
import { formatDue } from "@/lib/format";
import { LoadState, Pager } from "./admin-page";

const PAGE = 25;

function sentence({ action, targetUsername, details }: AdminAction): string {
  if (action === "suspend") return `Suspended ${targetUsername}`;
  if (action === "lift_suspension") return `Lifted the suspension of ${targetUsername}`;
  const changes = Object.entries(details).map(
    ([group, change]) => `${QUOTA_LABELS[group as QuotaGroup].name} from ${change.from} to ${change.to}`,
  );
  return `Changed daily limits: ${changes.join(", ")}`;
}

export function ActionList({ actions }: { actions: AdminAction[] }) {
  return (
    <ul className="divide-y divide-slate-100">
      {actions.map((a) => (
        <li key={a.id} className="py-2.5 text-sm">
          <div className="flex flex-wrap justify-between gap-x-4">
            <span className="text-slate-900">{sentence(a)}</span>
            <span className="text-xs text-slate-600">
              {a.admin}, {formatDue(a.createdAt)}
            </span>
          </div>
          {a.reason && <p className="break-words text-slate-600">Reason: {a.reason}</p>}
        </li>
      ))}
    </ul>
  );
}

export function ActionsPanel() {
  const [offset, setOffset] = useState(0);
  const { data, error } = useAdminData<{ actions: AdminAction[]; hasMore: boolean }>(
    `/actions?limit=${PAGE}&offset=${offset}`,
  );
  return (
    <Panel title="Administrative actions" description="Every suspension and quota change, newest first.">
      <LoadState error={error} loading={!data} />
      {data?.actions.length === 0 && <p className="text-sm text-slate-600">Nothing has been changed yet.</p>}
      {data && <ActionList actions={data.actions} />}
      {data && <Pager offset={offset} limit={PAGE} hasMore={data.hasMore} onChange={setOffset} />}
    </Panel>
  );
}
