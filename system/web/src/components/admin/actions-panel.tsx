"use client";

import { useState } from "react";
import { cardClass, Panel } from "@/components/ui";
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
    <ul className="space-y-2.5">
      {actions.map((a) => (
        <li key={a.id} className={cardClass}>
          <div className="flex flex-wrap justify-between gap-x-4">
            <span className="min-w-0 font-semibold break-words">{sentence(a)}</span>
            <span className="min-w-0 text-sm break-words text-ink-2">
              {a.admin}, <span className="font-mono text-xs">{formatDue(a.createdAt)}</span>
            </span>
          </div>
          {a.reason && <p className="mt-1 text-sm break-words text-ink-2">Reason: {a.reason}</p>}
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
    <Panel title="Administrative actions" description="Every suspension and quota change, newest first">
      <LoadState error={error} loading={!data} />
      {data?.actions.length === 0 && <p className="text-ink-2">Nothing has been changed yet.</p>}
      {data && <ActionList actions={data.actions} />}
      {data && <Pager offset={offset} limit={PAGE} hasMore={data.hasMore} onChange={setOffset} />}
    </Panel>
  );
}
