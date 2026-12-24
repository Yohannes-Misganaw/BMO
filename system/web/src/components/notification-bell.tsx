"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatDue, fromLocalInputValue, toLocalInputValue } from "@/lib/format";
import type { AppNotification } from "@/lib/types";

const POLL_MS = 60_000;

type Snooze = { preset: "15m" | "1h" | "morning" } | { until: string };

type NotificationPage = { notifications: AppNotification[]; unreadCount: number; hasMore: boolean };

const deliveryKey = (n: AppNotification) => `${n.id}:${n.deliveredAt}`;

function showBrowserNotifications(fresh: AppNotification[]) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  for (const item of fresh) {
    if (!item.channels.browser) continue;
    try {
      new Notification(item.task.title, { body: item.message, tag: item.id });
    } catch {
      return;
    }
  }
}

function NotificationRow({
  item,
  onSnooze,
  onDismiss,
}: {
  item: AppNotification;
  onSnooze: (item: AppNotification, snooze: Snooze) => Promise<boolean>;
  onDismiss: (item: AppNotification) => Promise<void>;
}) {
  const [picking, setPicking] = useState(false);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const button = "rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-50";

  return (
    <li className={`px-4 py-3 ${item.readAt ? "" : "bg-indigo-50/60"}`}>
      <p className="text-sm font-medium text-slate-900">{item.task.title}</p>
      <p className="mt-0.5 text-sm text-slate-700">{item.message}</p>
      <p className="mt-1 text-xs text-slate-500">
        {formatDue(item.deliveredAt)}
        {item.task.isCompleted ? " · task done" : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label={`Actions for ${item.task.title}`}>
        <button type="button" disabled={busy} className={button} onClick={() => void run(() => onSnooze(item, { preset: "15m" }))}>
          15 min
        </button>
        <button type="button" disabled={busy} className={button} onClick={() => void run(() => onSnooze(item, { preset: "1h" }))}>
          1 hour
        </button>
        <button
          type="button"
          disabled={busy}
          className={button}
          onClick={() => void run(() => onSnooze(item, { preset: "morning" }))}
        >
          Next morning
        </button>
        <button type="button" disabled={busy} className={button} onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
          Pick a time…
        </button>
        <button type="button" disabled={busy} className={`${button} text-rose-700`} onClick={() => void run(() => onDismiss(item))}>
          Dismiss
        </button>
      </div>
      {picking && (
        <form
          className="mt-2 flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const until = fromLocalInputValue(custom);
            if (until) void run(async () => (await onSnooze(item, { until })) && setPicking(false));
          }}
        >
          <label className="sr-only" htmlFor={`snooze-${item.id}`}>
            Remind me at
          </label>
          <input
            id={`snooze-${item.id}`}
            type="datetime-local"
            required
            min={toLocalInputValue(new Date().toISOString())}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            className="rounded-md border border-slate-500 px-2 py-1 text-xs"
          />
          <button type="submit" disabled={busy || !custom} className="rounded-md bg-indigo-600 px-2 py-1 text-xs text-white disabled:opacity-50">
            Snooze
          </button>
        </form>
      )}
    </li>
  );
}

export function NotificationBell() {
  const [latest, setLatest] = useState<AppNotification[]>([]);
  const [latestHasMore, setLatestHasMore] = useState(false);
  const [older, setOlder] = useState<AppNotification[]>([]);
  const [olderHasMore, setOlderHasMore] = useState(false);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<NotificationPage>("/api/notifications");
      setLatest(res.notifications);
      setLatestHasMore(res.hasMore);
      setUnread(res.unreadCount);
      setError(null);
      const unseen = res.notifications.filter((n) => !n.readAt && !seen.current?.has(deliveryKey(n)));
      if (seen.current) showBrowserNotifications(unseen);
      seen.current = new Set([...(seen.current ?? []), ...res.notifications.map(deliveryKey)]);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const poll = setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      bell.current?.focus();
    };
    const onClick = (event: MouseEvent) => {
      if (panel.current && !panel.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  const latestIds = new Set(latest.map((n) => n.id));
  const items = [...latest, ...older.filter((n) => !latestIds.has(n.id))];
  const hasMore = older.length > 0 ? olderHasMore : latestHasMore;

  function remove(id: string) {
    setLatest((list) => list.filter((n) => n.id !== id));
    setOlder((list) => list.filter((n) => n.id !== id));
  }

  function handledElsewhere(err: unknown, item: AppNotification) {
    if (!(err instanceof ApiError) || err.status !== 404) return false;
    remove(item.id);
    setError(null);
    void load();
    return true;
  }

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      setOlder([]);
      setOlderHasMore(false);
    }
    const shown = latest.filter((n) => n.channels.inApp && !n.readAt).map((n) => n.id);
    if (next && shown.length > 0) {
      try {
        await api("/api/notifications/read", { method: "POST", body: JSON.stringify({ ids: shown }) });
        await load();
      } catch (err) {
        setError((err as Error).message);
      }
    }
  }

  const visible = items.filter((n) => n.channels.inApp);

  async function loadOlder() {
    const last = items.at(-1);
    if (!last) return;
    setLoadingMore(true);
    try {
      const res = await api<NotificationPage>(`/api/notifications?before=${encodeURIComponent(last.deliveredAt)}`);
      setOlder((list) => [...list, ...res.notifications.filter((n) => !list.some((m) => m.id === n.id))]);
      setOlderHasMore(res.hasMore);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }

  async function snooze(item: AppNotification, body: Snooze): Promise<boolean> {
    try {
      await api(`/api/notifications/${item.id}/snooze`, { method: "POST", body: JSON.stringify(body) });
      remove(item.id);
      setError(null);
      void load();
      return true;
    } catch (err) {
      if (!handledElsewhere(err, item)) setError((err as Error).message);
      return false;
    }
  }

  async function dismiss(item: AppNotification) {
    try {
      await api(`/api/notifications/${item.id}/dismiss`, { method: "POST" });
      remove(item.id);
      setError(null);
      void load();
    } catch (err) {
      if (!handledElsewhere(err, item)) setError((err as Error).message);
    }
  }

  return (
    <div className="relative" ref={panel}>
      <button
        ref={bell}
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" strokeLinecap="round" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 z-20 mt-2 w-96 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
            <h2 className="text-sm font-semibold text-slate-900">Reminders</h2>
            <Link href="/settings" className="text-xs text-indigo-600 hover:underline">
              Notification settings
            </Link>
          </div>
          {error && (
            <p role="alert" className="px-4 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}
          {visible.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">No reminders right now.</p>
          ) : (
            <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
              {visible.map((item) => (
                <NotificationRow key={item.id} item={item} onSnooze={snooze} onDismiss={dismiss} />
              ))}
            </ul>
          )}
          {hasMore && (
            <div className="border-t border-slate-100 px-4 py-2 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadOlder()}
                className="text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50"
              >
                Show older
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
