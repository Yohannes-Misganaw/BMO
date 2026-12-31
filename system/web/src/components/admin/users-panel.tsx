"use client";

import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import {
  Badge,
  type BadgeTone,
  dangerButton,
  failure,
  ghostButton,
  inputClass,
  labelClass,
  LabeledInput,
  linkClass,
  Panel,
  primaryButton,
  secondaryButton,
  smallIconButton,
  type Status,
  StatusLine,
} from "@/components/ui";
import { type AdminAction, adminApi, type AdminUser, useAdminData } from "@/lib/admin";
import { formatDate, formatDue } from "@/lib/format";
import { ActionList } from "./actions-panel";
import { LoadState, Pager } from "./admin-page";

const PAGE = 25;
type Detail = { user: AdminUser; actions: AdminAction[] };

function accountState(user: AdminUser): { text: string; tone: BadgeTone } {
  if (user.status === "suspended") return { text: "Suspended", tone: "red" };
  if (user.deletionScheduledAt) return { text: "Being deleted", tone: "amber" };
  return user.role === "admin" ? { text: "Administrator", tone: "mist" } : { text: "Active", tone: "plain" };
}

function UserDetail({ userId, onChanged, onClose }: { userId: string; onChanged: () => void; onClose: () => void }) {
  const { data, error, setData } = useAdminData<Detail>(`/users/${userId}`);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function act(path: "suspend" | "lift-suspension") {
    setBusy(true);
    setStatus(null);
    try {
      const body = reason.trim() ? { reason: reason.trim() } : {};
      setData(await adminApi<Detail>(`/users/${userId}/${path}`, { method: "POST", body: JSON.stringify(body) }));
      setConfirming(false);
      setReason("");
      onChanged();
    } catch (err) {
      setStatus(failure(err));
    } finally {
      setBusy(false);
    }
  }

  const closeButton = (
    <button type="button" aria-label="Close this account" className={smallIconButton} onClick={onClose}>
      <Icon icon={Cancel01Icon} size={17} aria-hidden />
    </button>
  );

  if (!data) {
    return (
      <Panel title="Account" actions={closeButton}>
        <LoadState error={error} loading />
      </Panel>
    );
  }
  const { user, actions } = data;
  const suspended = user.status === "suspended";
  const facts: [string, string][] = [
    ["Email", user.email],
    ["Joined", formatDate(user.createdAt)],
    ["Last active", formatDue(user.lastActiveAt) ?? "Never"],
  ];
  const state = accountState(user);

  return (
    <Panel title={user.displayName ?? user.username} description={user.displayName && user.username} actions={closeButton}>
      <p>
        <Badge tone={state.tone}>{state.text}</Badge>
      </p>
      <dl className="grid grid-cols-2 gap-3">
        {[
          ["Tasks", user.taskCount],
          ["AI calls today", user.aiCallsToday],
        ].map(([name, value]) => (
          <div key={name} className="rounded-md bg-surface p-4">
            <dt className="text-sm font-semibold text-ink-2">{name}</dt>
            <dd className="mt-1 font-mono text-[1.75rem] leading-tight">{value}</dd>
          </div>
        ))}
      </dl>
      <dl className="divide-y divide-line text-sm">
        {facts.map(([name, value]) => (
          <div key={name} className="flex min-h-10 items-center justify-between gap-4">
            <dt className="shrink-0 text-ink-2">{name}</dt>
            <dd className="min-w-0 text-right break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {suspended && user.suspensionReason && (
        <p className="rounded-md bg-red-soft px-4 py-3 break-words text-red-deep">
          Suspended {formatDue(user.suspendedAt)}: {user.suspensionReason}
        </p>
      )}

      {user.role !== "admin" && confirming && (
        <form
          className="flex flex-col gap-3.5 rounded-md bg-red-soft p-4.5"
          onSubmit={(event) => {
            event.preventDefault();
            void act("suspend");
          }}
        >
          <LabeledInput
            label="Reason for the suspension"
            required
            autoFocus
            minLength={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <p className="text-sm">{user.username} is signed out everywhere and cannot sign in until you lift the suspension.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={dangerButton}>
              Suspend account
            </button>
            <button type="button" disabled={busy} className={ghostButton} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!confirming &&
        user.role !== "admin" &&
        (suspended ? (
          <button type="button" disabled={busy} className={`${primaryButton} self-start`} onClick={() => void act("lift-suspension")}>
            Lift suspension
          </button>
        ) : (
          <button type="button" className={`${secondaryButton} self-start`} onClick={() => setConfirming(true)}>
            Suspend…
          </button>
        ))}
      <StatusLine status={status} />
      {actions.length > 0 && (
        <div>
          <h3 className="mb-2.5 font-semibold">History</h3>
          <ActionList actions={actions} />
        </div>
      )}
    </Panel>
  );
}

export function UsersPanel() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ q: "", status: "" });
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  const openedFrom = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (selected) detail.current?.focus();
  }, [selected]);

  function close() {
    setSelected(null);
    openedFrom.current?.focus();
  }

  const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  const { data, error, reload } = useAdminData<{ users: AdminUser[]; total: number }>(`/users?${params}`);

  function apply(next: { q: string; status: string }) {
    setQuery(next);
    setOffset(0);
  }

  const cell = "border-t border-line px-2.5 py-3.5";

  return (
    <div className={`grid min-w-0 items-start gap-5 ${selected ? "xl:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_26.25rem]" : ""}`}>
      {selected && (
        <div ref={detail} tabIndex={-1} role="region" aria-label="Selected account" className="min-w-0 rounded-lg outline-none xl:order-2">
          <UserDetail key={selected} userId={selected} onChanged={reload} onClose={close} />
        </div>
      )}
      <Panel
        title="Accounts"
        description="Task content is never shown here"
        actions={
          data && (
            <span className="font-mono text-sm text-ink-2">
              {data.total} {data.total === 1 ? "account" : "accounts"}
            </span>
          )
        }
      >
        <form
          role="search"
          className="flex flex-wrap items-end gap-3 [&>label:first-child]:min-w-48 [&>label:first-child]:flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            apply({ ...query, q: search.trim() });
          }}
        >
          <LabeledInput label="Name or email" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>Status</span>
            <select value={query.status} onChange={(e) => apply({ q: search.trim(), status: e.target.value })} className={inputClass}>
              <option value="">Any</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
          <button type="submit" className={`${primaryButton} min-h-11`}>
            Search
          </button>
        </form>
        <LoadState error={error} loading={!data} />
        {data?.users.length === 0 && <p className="text-ink-2">No accounts match.</p>}
        {data && data.users.length > 0 && (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Accounts table">
            <table className="w-full border-collapse text-left">
              <thead className="text-sm text-ink-2">
                <tr>
                  {["User", "Email", "Last active", "Status"].map((name) => (
                    <th key={name} className="px-2.5 py-2 font-semibold">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.users.map((user) => {
                  const state = accountState(user);
                  return (
                    <tr key={user.id} className={user.id === selected ? "bg-mist" : undefined}>
                      <td className={cell}>
                        <button
                          type="button"
                          className={linkClass}
                          onClick={(event) => {
                            openedFrom.current = event.currentTarget;
                            setSelected(user.id);
                          }}
                        >
                          {user.username}
                        </button>
                      </td>
                      <td className={`max-w-40 truncate 2xl:max-w-56 ${cell}`}>{user.email}</td>
                      <td className={`font-mono text-sm whitespace-nowrap ${cell}`}>{formatDue(user.lastActiveAt) ?? "Never"}</td>
                      <td className={cell}>
                        <Badge tone={state.tone}>{state.text}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager offset={offset} limit={PAGE} hasMore={offset + PAGE < data.total} onChange={setOffset} />}
      </Panel>
    </div>
  );
}
