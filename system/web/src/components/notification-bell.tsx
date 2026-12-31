"use client";

import { Notification01Icon } from "@hugeicons/core-free-icons";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { cardClass, iconButton, LabeledInput, linkClass, primaryButton, smallButton, smallGhostButton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { formatShortDue, fromLocalInputValue, toLocalInputValue } from "@/lib/format";
import { dismissAll, type NotificationPage } from "@/lib/reminders";
import type { AppNotification } from "@/lib/types";

const POLL_MS = 60_000;

type Snooze = { preset: "15m" | "1h" | "morning" } | { until: string };

const SNOOZES = [
  { preset: "15m", label: { short: "15 min", long: "in 15 minutes" } },
  { preset: "1h", label: { short: "1 hour", long: "in 1 hour" } },
  { preset: "morning", label: { short: "Morning", long: "in the morning" } },
] as const;

const rowButton =
  "min-h-8 rounded-full border border-line bg-ground px-2 text-sm font-semibold hover:bg-surface disabled:opacity-50";

const pageBefore = (before: string | null) =>
  api<NotificationPage>(`/api/notifications${before ? `?before=${encodeURIComponent(before)}` : ""}`);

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

  return (
    <li className={cardClass}>
      <div className="flex items-baseline gap-2">
        {!item.readAt && <span role="img" aria-label="Unread" className="size-2 shrink-0 self-center rounded-full bg-cobalt" />}
        <h3 className="min-w-0 flex-1 font-semibold break-words">{item.task.title}</h3>
        <time dateTime={item.deliveredAt} className="shrink-0 font-mono text-xs text-ink-2">
          {formatShortDue(item.deliveredAt)}
        </time>
      </div>
      <p className="mt-1.5 text-sm break-words text-ink-2">
        {item.message}
        {item.task.isCompleted ? " This task is done." : ""}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-1" role="group" aria-label={`Actions for ${item.task.title}`}>
        {SNOOZES.map(({ preset, label }) => (
          <button
            key={preset}
            type="button"
            disabled={busy}
            className={rowButton}
            aria-label={`Remind me again ${label.long}`}
            onClick={() => void run(() => onSnooze(item, { preset }))}
          >
            {label.short}
          </button>
        ))}
        <button type="button" disabled={busy} className={rowButton} onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
          Pick a time
        </button>
        <button
          type="button"
          disabled={busy}
          className="ml-auto min-h-8 rounded-full px-2 text-sm font-semibold text-red-deep hover:bg-red-soft disabled:opacity-50"
          onClick={() => void run(() => onDismiss(item))}
        >
          Dismiss
        </button>
      </div>
      {picking && (
        <form
          className="mt-2.5 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const until = fromLocalInputValue(custom);
            if (until) void run(async () => (await onSnooze(item, { until })) && setPicking(false));
          }}
        >
          <LabeledInput
            label="Remind me at"
            type="datetime-local"
            required
            min={toLocalInputValue(new Date().toISOString())}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
          <button type="submit" disabled={busy || !custom} className={primaryButton}>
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
  const [clearing, setClearing] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await pageBefore(null);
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
      const res = await pageBefore(last.deliveredAt);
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

  async function clearAll() {
    const newest = visible[0]?.deliveredAt;
    if (!newest) return;
    setClearing(true);
    try {
      await dismissAll(newest, pageBefore, async (item) => {
        try {
          await api(`/api/notifications/${item.id}/dismiss`, { method: "POST" });
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 404) throw err;
        }
        remove(item.id);
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="relative" ref={panel}>
      <button
        ref={bell}
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        aria-label={unread ? `Reminders, ${unread} unread` : "Reminders"}
        className={`relative ${iconButton}`}
      >
        <Icon icon={Notification01Icon} size={18} aria-hidden />
        {unread > 0 && (
          <span className="absolute -top-0.75 -right-0.75 grid h-4.75 min-w-4.75 place-items-center rounded-full bg-red-deep px-1 text-xs font-semibold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Reminders"
          className="absolute right-0 z-20 mt-3 flex max-h-[calc(100dvh-7rem)] w-110 max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto rounded-lg border border-glass-edge bg-ground p-4 shadow-float sm:p-5"
        >
          <div className="flex items-center justify-between gap-3 px-1">
            <h2 className="text-lg font-semibold">Reminders</h2>
            {visible.length > 0 && (
              <button type="button" disabled={clearing} className={smallGhostButton} onClick={() => void clearAll()}>
                {clearing ? "Clearing…" : "Clear all"}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="px-1 text-sm font-semibold text-red-deep">
              {error}
            </p>
          )}
          {visible.length === 0 ? (
            <p className="px-1 py-6 text-center text-ink-2">No reminders right now.</p>
          ) : (
            <ul className="space-y-2.5">
              {visible.map((item) => (
                <NotificationRow key={item.id} item={item} onSnooze={snooze} onDismiss={dismiss} />
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between gap-3 px-1 text-sm">
            <Link href="/settings" className={linkClass}>
              Reminder settings
            </Link>
            {hasMore && (
              <button type="button" disabled={loadingMore} onClick={() => void loadOlder()} className={smallButton}>
                Show older
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
