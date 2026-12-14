"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Category, CategoryOverride, Channels, Preferences } from "@/lib/types";

const CHANNEL_LABELS: { key: keyof Channels; label: string; hint: string }[] = [
  { key: "inApp", label: "In-app", hint: "Badge and list under the bell" },
  { key: "browser", label: "Browser", hint: "System notification while TaPS is open in a tab" },
  { key: "push", label: "Push", hint: "Phone and desktop apps (available once the mobile app ships)" },
];

const input = "rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const primary = "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50";
const secondary = "rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50";

type Status = { kind: "error" | "ok"; text: string } | null;

const MIDNIGHT = "24:00";

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return status.kind === "error" ? (
    <p role="alert" className="text-sm text-rose-700">
      {status.text}
    </p>
  ) : (
    <p role="status" className="text-sm text-emerald-700">
      {status.text}
    </p>
  );
}

function ChannelBoxes({
  value,
  onChange,
  idPrefix,
}: {
  value: Channels;
  onChange: (next: Channels) => void;
  idPrefix: string;
}) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      {CHANNEL_LABELS.map(({ key, label, hint }) => (
        <label key={key} htmlFor={`${idPrefix}-${key}`} className="flex items-start gap-2 text-sm text-slate-700">
          <input
            id={`${idPrefix}-${key}`}
            type="checkbox"
            checked={value[key]}
            onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          <span>
            {label}
            <span className="block text-xs text-slate-500">{hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function BrowserPermission() {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported" | null>(null);

  useEffect(() => {
    const handle = setTimeout(
      () => setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission),
      0,
    );
    return () => clearTimeout(handle);
  }, []);

  if (permission === null || permission === "granted") return null;
  if (permission === "unsupported") {
    return <p className="text-xs text-slate-500">This browser does not support notifications.</p>;
  }
  if (permission === "denied") {
    return <p className="text-xs text-amber-700">Browser notifications are blocked. Allow them in the site settings.</p>;
  }
  return (
    <button
      type="button"
      className="text-xs font-medium text-indigo-600 hover:underline"
      onClick={() => void Notification.requestPermission().then(setPermission)}
    >
      Allow browser notifications
    </button>
  );
}

function EndOfWindow({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const midnight = value === MIDNIGHT;
  const [lastTime, setLastTime] = useState(midnight ? "21:00" : value);
  return (
    <div className="flex items-end gap-3">
      <label className="text-sm text-slate-600">
        <span className="block text-xs font-medium">Until</span>
        <input
          type="time"
          required={!midnight}
          disabled={midnight}
          value={midnight ? "" : value}
          onChange={(e) => {
            setLastTime(e.target.value);
            onChange(e.target.value);
          }}
          className={input}
        />
      </label>
      <label className="flex items-center gap-1.5 pb-2 text-xs text-slate-600">
        <input type="checkbox" checked={midnight} onChange={(e) => onChange(e.target.checked ? MIDNIGHT : lastTime)} />
        Until midnight
      </label>
    </div>
  );
}

function GlobalForm({ initial, onSaved }: { initial: Preferences; onSaved: (prefs: Preferences) => void }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (form.windowStart >= form.windowEnd) {
      setStatus({ kind: "error", text: "The delivery window must start before it ends." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await api<{ preferences: Preferences }>("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          windowStart: form.windowStart,
          windowEnd: form.windowEnd,
          maxRemindersPerTask: form.maxRemindersPerTask,
          maxDailyReminders: form.maxDailyReminders,
          channels: form.channels,
        }),
      });
      onSaved(res.preferences);
      setStatus({ kind: "ok", text: "Saved. Upcoming reminders will follow these settings." });
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <fieldset className="flex flex-wrap items-end gap-4">
        <legend className="mb-2 text-sm font-medium text-slate-900">Delivery window</legend>
        <label className="text-sm text-slate-600">
          <span className="block text-xs font-medium">From</span>
          <input
            type="time"
            required
            value={form.windowStart}
            onChange={(e) => setForm({ ...form, windowStart: e.target.value })}
            className={input}
          />
        </label>
        <EndOfWindow value={form.windowEnd} onChange={(windowEnd) => setForm({ ...form, windowEnd })} />
      </fieldset>

      <div className="flex flex-wrap gap-4">
        <label className="text-sm text-slate-600">
          <span className="block text-xs font-medium">Reminders per task</span>
          <input
            type="number"
            min={0}
            max={5}
            required
            value={form.maxRemindersPerTask}
            onChange={(e) => setForm({ ...form, maxRemindersPerTask: Number(e.target.value) })}
            className={`${input} w-24`}
          />
        </label>
        <label className="text-sm text-slate-600">
          <span className="block text-xs font-medium">Reminders per day</span>
          <input
            type="number"
            min={0}
            max={50}
            required
            value={form.maxDailyReminders}
            onChange={(e) => setForm({ ...form, maxDailyReminders: Number(e.target.value) })}
            className={`${input} w-24`}
          />
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-slate-900">Channels</legend>
        <ChannelBoxes value={form.channels} onChange={(channels) => setForm({ ...form, channels })} idPrefix="global" />
        {form.channels.browser && <BrowserPermission />}
      </fieldset>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy} className={primary}>
          Save
        </button>
        <StatusLine status={status} />
      </div>
    </form>
  );
}

function OverrideRow({
  category,
  override,
  defaults,
  onChanged,
}: {
  category: Category;
  override: CategoryOverride | undefined;
  defaults: Preferences;
  onChanged: (overrides: CategoryOverride[] | null, categoryId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [useWindow, setUseWindow] = useState(Boolean(override?.windowStart));
  const [windowStart, setWindowStart] = useState(override?.windowStart ?? defaults.windowStart);
  const [windowEnd, setWindowEnd] = useState(override?.windowEnd ?? defaults.windowEnd);
  const [useMax, setUseMax] = useState(override?.maxRemindersPerTask != null);
  const [max, setMax] = useState(override?.maxRemindersPerTask ?? defaults.maxRemindersPerTask);
  const [useChannels, setUseChannels] = useState(Boolean(override?.channels));
  const [channels, setChannels] = useState(override?.channels ?? defaults.channels);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const summary = override
    ? [
        override.windowStart && `${override.windowStart}–${override.windowEnd}`,
        override.maxRemindersPerTask != null && `${override.maxRemindersPerTask} per task`,
        override.channels &&
          (CHANNEL_LABELS.filter((c) => override.channels![c.key])
            .map((c) => c.label)
            .join(", ") || "no channels"),
      ]
        .filter(Boolean)
        .join(" · ") || "Same as global"
    : "Same as global";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (useWindow && windowStart >= windowEnd) {
      setStatus({ kind: "error", text: "The delivery window must start before it ends." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await api<{ categoryOverrides: CategoryOverride[] }>(`/api/preferences/categories/${category.id}`, {
        method: "PUT",
        body: JSON.stringify({
          windowStart: useWindow ? windowStart : null,
          windowEnd: useWindow ? windowEnd : null,
          maxRemindersPerTask: useMax ? max : null,
          channels: useChannels ? channels : null,
        }),
      });
      onChanged(res.categoryOverrides, category.id);
      setEditing(false);
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setStatus(null);
    try {
      await api(`/api/preferences/categories/${category.id}`, { method: "DELETE" });
      onChanged(null, category.id);
      setEditing(false);
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-900">{category.name}</p>
          <p className="text-xs text-slate-500">{summary}</p>
        </div>
        <button type="button" className={secondary} onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
          {editing ? "Close" : "Customize"}
        </button>
      </div>
      {editing && (
        <form onSubmit={save} className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={useWindow} onChange={(e) => setUseWindow(e.target.checked)} />
            Own delivery window
          </label>
          {useWindow && (
            <div className="flex gap-3 pl-6">
              <label className="text-xs text-slate-600">
                From
                <input type="time" required value={windowStart} onChange={(e) => setWindowStart(e.target.value)} className={`${input} block`} />
              </label>
              <EndOfWindow value={windowEnd} onChange={setWindowEnd} />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={useMax} onChange={(e) => setUseMax(e.target.checked)} />
            Own reminders per task
          </label>
          {useMax && (
            <label className="block pl-6 text-xs text-slate-600">
              Reminders per task
              <input
                type="number"
                min={0}
                max={5}
                required
                value={max}
                onChange={(e) => setMax(Number(e.target.value))}
                className={`${input} block w-24`}
              />
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={useChannels} onChange={(e) => setUseChannels(e.target.checked)} />
            Own channels
          </label>
          {useChannels && (
            <div className="pl-6">
              <ChannelBoxes value={channels} onChange={setChannels} idPrefix={`cat-${category.id}`} />
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="submit" disabled={busy} className={primary}>
              Save
            </button>
            {override && (
              <button type="button" disabled={busy} className={secondary} onClick={() => void remove()}>
                Use global settings
              </button>
            )}
            <StatusLine status={status} />
          </div>
        </form>
      )}
    </li>
  );
}

export function NotificationSettings() {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [overrides, setOverrides] = useState<CategoryOverride[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<Status>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{ preferences: Preferences; categoryOverrides: CategoryOverride[] }>("/api/preferences"),
      api<{ categories: Category[] }>("/api/categories"),
    ])
      .then(([p, c]) => {
        setPrefs(p.preferences);
        setOverrides(p.categoryOverrides);
        setCategories(c.categories);
      })
      .catch((err: Error) => setStatus({ kind: "error", text: err.message }));
  }, []);

  async function reset() {
    if (!window.confirm("Reset notification settings and category overrides to the defaults?")) return;
    setResetting(true);
    setStatus(null);
    try {
      const res = await api<{ preferences: Preferences; categoryOverrides: CategoryOverride[] }>(
        "/api/preferences/notifications/reset",
        { method: "POST" },
      );
      setPrefs(res.preferences);
      setOverrides(res.categoryOverrides);
      setVersion((v) => v + 1);
      setStatus({ kind: "ok", text: "Notification settings are back to the defaults." });
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    } finally {
      setResetting(false);
    }
  }

  if (!prefs) {
    return status ? <StatusLine status={status} /> : <p className="text-sm text-slate-500">Loading settings…</p>;
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Reminders</h2>
            <p className="text-sm text-slate-500">
              TaPS reminds you about tasks due in the next two weeks, timed around their priority and effort.
            </p>
          </div>
          <button type="button" disabled={resetting} className={secondary} onClick={() => void reset()}>
            Reset to defaults
          </button>
        </div>
        <GlobalForm key={`global-${version}`} initial={prefs} onSaved={setPrefs} />
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">By category</h2>
        <p className="text-sm text-slate-500">Override the window, limit or channels for one category.</p>
        <ul className="mt-2 divide-y divide-slate-100">
          {categories.map((category) => (
            <OverrideRow
              key={`${category.id}-${version}-${prefs.windowStart}-${prefs.windowEnd}-${prefs.maxRemindersPerTask}-${JSON.stringify(prefs.channels)}`}
              category={category}
              override={overrides.find((o) => o.categoryId === category.id)}
              defaults={prefs}
              onChanged={(next, categoryId) =>
                setOverrides(next ?? ((list) => list.filter((o) => o.categoryId !== categoryId)))
              }
            />
          ))}
        </ul>
      </section>
      <StatusLine status={status} />
    </div>
  );
}
