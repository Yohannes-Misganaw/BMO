"use client";

import { useEffect, useRef, useState } from "react";
import {
  dangerButton,
  failure,
  inputClass,
  LabeledInput,
  Panel,
  primaryButton,
  secondaryButton,
  type Status,
  StatusLine,
} from "@/components/ui";
import { type AdminAction, adminApi, type AdminUser, useAdminData } from "@/lib/admin";
import { formatDate, formatDue } from "@/lib/format";
import { ActionList } from "./actions-panel";
import { LoadState, Pager } from "./admin-page";

const PAGE = 25;
type Detail = { user: AdminUser; actions: AdminAction[] };

function accountState(user: AdminUser): { text: string; className: string } {
  if (user.status === "suspended") return { text: "Suspended", className: "text-rose-700" };
  if (user.deletionScheduledAt) return { text: "Being deleted", className: "text-amber-800" };
  return { text: user.role === "admin" ? "Administrator" : "Active", className: "text-slate-600" };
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

  if (!data) {
    return (
      <Panel title="Account">
        <LoadState error={error} loading />
      </Panel>
    );
  }
  const { user, actions } = data;
  const suspended = user.status === "suspended";
  const facts: [string, string | number][] = [
    ["Email", user.email],
    ["Status", accountState(user).text],
    ["Joined", formatDate(user.createdAt)],
    ["Last active", formatDue(user.lastActiveAt) ?? "Never"],
    ["Tasks", user.taskCount],
    ["AI calls today", user.aiCallsToday],
  ];

  return (
    <Panel title={user.displayName ? `${user.displayName} (${user.username})` : user.username}>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        {facts.map(([name, value]) => (
          <div key={name} className="min-w-0">
            <dt className="text-xs text-slate-600">{name}</dt>
            <dd className="truncate text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      {suspended && user.suspensionReason && (
        <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          Suspended {formatDue(user.suspendedAt)}: {user.suspensionReason}
        </p>
      )}

      {user.role !== "admin" && confirming && (
        <form
          className="mt-4 space-y-3"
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
            className="w-full"
          />
          <p className="text-sm text-slate-600">
            {user.username} is signed out everywhere and cannot sign in until you lift the suspension.
          </p>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={dangerButton}>
              Suspend account
            </button>
            <button type="button" disabled={busy} className={secondaryButton} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!confirming && (
        <div className="mt-4 flex gap-2">
          {user.role !== "admin" &&
            (suspended ? (
              <button type="button" disabled={busy} className={primaryButton} onClick={() => void act("lift-suspension")}>
                Lift suspension
              </button>
            ) : (
              <button type="button" className={secondaryButton} onClick={() => setConfirming(true)}>
                Suspend…
              </button>
            ))}
          <button type="button" className={secondaryButton} onClick={onClose}>
            Close
          </button>
        </div>
      )}
      <div className="mt-3">
        <StatusLine status={status} />
      </div>
      {actions.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-medium text-slate-900">History</h3>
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

  return (
    <div className="space-y-6">
      {selected && (
        <div ref={detail} tabIndex={-1} role="region" aria-label="Selected account" className="outline-none">
          <UserDetail key={selected} userId={selected} onChanged={reload} onClose={close} />
        </div>
      )}
      <Panel title="Accounts" description="Task content is never shown here.">
        <form
          role="search"
          className="mb-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            apply({ ...query, q: search.trim() });
          }}
        >
          <LabeledInput label="Name or email" type="search" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
          <label className="text-sm text-slate-600">
            <span className="block text-xs font-medium">Status</span>
            <select
              value={query.status}
              onChange={(e) => apply({ q: search.trim(), status: e.target.value })}
              className={`${inputClass} mt-1`}
            >
              <option value="">Any</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
          <button type="submit" className={primaryButton}>
            Search
          </button>
        </form>
        <LoadState error={error} loading={!data} />
        {data?.users.length === 0 && <p className="text-sm text-slate-600">No accounts match.</p>}
        {data && data.users.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-600">
                <tr>
                  <th className="py-1.5 font-medium">User</th>
                  <th className="py-1.5 font-medium">Email</th>
                  <th className="py-1.5 font-medium">Last active</th>
                  <th className="py-1.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((user) => {
                  const state = accountState(user);
                  return (
                    <tr key={user.id} className="border-t border-slate-100 text-slate-800">
                      <td className="py-2 pr-4">
                        <button
                          type="button"
                          className="font-medium text-indigo-700 hover:underline"
                          onClick={(event) => {
                            openedFrom.current = event.currentTarget;
                            setSelected(user.id);
                            window.scrollTo({ top: 0 });
                          }}
                        >
                          {user.username}
                        </button>
                      </td>
                      <td className="max-w-56 truncate py-2 pr-4">{user.email}</td>
                      <td className="whitespace-nowrap py-2 pr-4">{formatDue(user.lastActiveAt) ?? "Never"}</td>
                      <td className={`py-2 ${state.className}`}>{state.text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <>
            <p className="mt-3 text-xs text-slate-600">
              {data.total} {data.total === 1 ? "account" : "accounts"}
            </p>
            <Pager offset={offset} limit={PAGE} hasMore={offset + PAGE < data.total} onChange={setOffset} />
          </>
        )}
      </Panel>
    </div>
  );
}
