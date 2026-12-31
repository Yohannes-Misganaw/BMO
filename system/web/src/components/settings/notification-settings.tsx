"use client";

import { PencilEdit01Icon, UndoIcon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import {
  cardClass,
  DayWindow,
  failure,
  LabeledInput,
  linkClass,
  Panel,
  primaryButton,
  secondaryButton,
  smallGhostButton,
  smallIconButton,
  type Status,
  StatusLine,
  success,
  Toggle,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useLocalData } from "@/lib/local/context";
import type { Category, CategoryOverride, Channels, Preferences } from "@/lib/types";
import type { SavePreferences } from "./settings-board";

const CHANNEL_LABELS: { key: keyof Channels; label: string; hint: string }[] = [
  { key: "inApp", label: "In the app", hint: "Shown under the bell" },
  { key: "browser", label: "Browser", hint: "System notification while BMO is open in a tab" },
  { key: "push", label: "Phone and desktop", hint: "Notifications from the BMO apps" },
];

const MIDNIGHT = "24:00";
const SAME = "Same as the rest";

function ChannelToggles({ value, onChange }: { value: Channels; onChange: (next: Channels) => void }) {
  return (
    <div className="space-y-3">
      {CHANNEL_LABELS.map(({ key, label, hint }) => (
        <Toggle key={key} label={label} note={hint} checked={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.checked })} />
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
    return <p className="text-sm text-ink-2">This browser does not support notifications.</p>;
  }
  if (permission === "denied") {
    return <p className="text-sm text-amber-deep">Browser notifications are blocked. Allow them in the site settings.</p>;
  }
  return (
    <button
      type="button"
      className={`self-start text-sm ${linkClass}`}
      onClick={() => void Notification.requestPermission().then(setPermission)}
    >
      Allow browser notifications
    </button>
  );
}

function EndOfWindow({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const midnight = value === MIDNIGHT;
  const [lastTime, setLastTime] = useState(midnight ? "21:00" : value);
  if (!midnight && value !== lastTime) setLastTime(value);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <LabeledInput
        label="Until"
        type="time"
        required={!midnight}
        disabled={midnight}
        value={midnight ? "" : value}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono"
      />
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="check size-5"
          checked={midnight}
          onChange={(e) => onChange(e.target.checked ? MIDNIGHT : lastTime)}
        />
        Until midnight
      </label>
    </div>
  );
}

export function RemindersPanel({
  prefs,
  onSave,
  onReset,
}: {
  prefs: Preferences;
  onSave: SavePreferences;
  onReset: () => Promise<Preferences>;
}) {
  const [form, setForm] = useState(prefs);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setStatus(null);
    try {
      await action();
      setStatus(success(done));
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (form.windowStart >= form.windowEnd) {
      setStatus({ kind: "error", text: "The delivery window must start before it ends." });
      return;
    }
    const { windowStart, windowEnd, maxRemindersPerTask, maxDailyReminders, channels } = form;
    void run(
      () => onSave({ windowStart, windowEnd, maxRemindersPerTask, maxDailyReminders, channels }),
      "Saved. Upcoming reminders will follow these settings.",
    );
  }

  function reset() {
    if (window.confirm("Reset reminder settings and category rules to the defaults?")) {
      void run(async () => setForm(await onReset()), "Back to the defaults.");
    }
  }

  return (
    <Panel
      title="Reminders"
      description="Sent when they help, never more than you allow"
      actions={
        <button type="button" disabled={busy} className={smallGhostButton} onClick={reset}>
          <Icon icon={UndoIcon} size={15} aria-hidden />
          Reset
        </button>
      }
    >
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="rounded-md bg-surface p-4.5">
          <p className="mb-3.5 flex flex-wrap justify-between gap-x-3 font-semibold">
            Delivery window
            <span className="font-mono text-sm font-normal">
              {form.windowStart} to {form.windowEnd}
            </span>
          </p>
          <DayWindow start={form.windowStart || "00:00"} end={form.windowEnd || "00:00"} tone="cobalt" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <LabeledInput
            label="From"
            type="time"
            required
            value={form.windowStart}
            onChange={(e) => setForm({ ...form, windowStart: e.target.value })}
            className="font-mono"
          />
          <EndOfWindow value={form.windowEnd} onChange={(windowEnd) => setForm({ ...form, windowEnd })} />
          <LabeledInput
            label="Reminders per day"
            type="number"
            min={0}
            max={50}
            required
            value={form.maxDailyReminders}
            onChange={(e) => setForm({ ...form, maxDailyReminders: Number(e.target.value) })}
            className="font-mono"
          />
          <LabeledInput
            label="Reminders per task"
            type="number"
            min={0}
            max={5}
            required
            value={form.maxRemindersPerTask}
            onChange={(e) => setForm({ ...form, maxRemindersPerTask: Number(e.target.value) })}
            className="font-mono"
          />
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 font-semibold">Channels</legend>
          <ChannelToggles value={form.channels} onChange={(channels) => setForm({ ...form, channels })} />
          {form.channels.browser && <BrowserPermission />}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>
            Save changes
          </button>
          <StatusLine status={status} />
        </div>
      </form>
    </Panel>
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
        override.windowStart && `${override.windowStart} to ${override.windowEnd}`,
        override.maxRemindersPerTask != null && `${override.maxRemindersPerTask} per task`,
        override.channels &&
          (CHANNEL_LABELS.filter((c) => override.channels![c.key])
            .map((c) => c.label)
            .join(", ") || "no channels"),
      ]
        .filter(Boolean)
        .join(", ") || SAME
    : SAME;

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
      setUseWindow(false);
      setWindowStart(defaults.windowStart);
      setWindowEnd(defaults.windowEnd);
      setUseMax(false);
      setMax(defaults.maxRemindersPerTask);
      setUseChannels(false);
      setChannels(defaults.channels);
      setEditing(false);
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={cardClass}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{category.name}</h3>
          <p className="mt-0.5 text-sm text-ink-2">{summary}</p>
        </div>
        <button
          type="button"
          className={smallIconButton}
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
          aria-label={`Rules for ${category.name}`}
        >
          <Icon icon={PencilEdit01Icon} size={15} aria-hidden />
        </button>
      </div>
      {editing && (
        <form onSubmit={save} className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
          <Toggle label="Own delivery window" checked={useWindow} onChange={(e) => setUseWindow(e.target.checked)} />
          {useWindow && (
            <div className="grid grid-cols-2 gap-3">
              <LabeledInput
                label="From"
                type="time"
                required
                value={windowStart}
                onChange={(e) => setWindowStart(e.target.value)}
                className="font-mono"
              />
              <EndOfWindow value={windowEnd} onChange={setWindowEnd} />
            </div>
          )}
          <Toggle label="Own number of reminders" checked={useMax} onChange={(e) => setUseMax(e.target.checked)} />
          {useMax && (
            <LabeledInput
              label="Reminders per task"
              type="number"
              min={0}
              max={5}
              required
              value={max}
              onChange={(e) => setMax(Number(e.target.value))}
              className="font-mono"
            />
          )}
          <Toggle label="Own channels" checked={useChannels} onChange={(e) => setUseChannels(e.target.checked)} />
          {useChannels && (
            <div className="rounded-md bg-ground p-3.5">
              <ChannelToggles value={channels} onChange={setChannels} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className={primaryButton}>
              Save rules
            </button>
            {override && (
              <button type="button" disabled={busy} className={secondaryButton} onClick={() => void remove()}>
                Remove rules
              </button>
            )}
            <StatusLine status={status} />
          </div>
        </form>
      )}
    </li>
  );
}

export function CategoryRulesPanel({
  prefs,
  overrides,
  version,
  onChange,
}: {
  prefs: Preferences;
  overrides: CategoryOverride[];
  version: number;
  onChange: (update: (list: CategoryOverride[]) => CategoryOverride[]) => void;
}) {
  const { categories } = useLocalData();
  const defaults = `${prefs.windowStart}-${prefs.windowEnd}-${prefs.maxRemindersPerTask}-${JSON.stringify(prefs.channels)}`;
  return (
    <Panel title="By category" description="Different reminder rules for one category">
      <ul className="space-y-2.5">
        {categories.map((category) => (
          <OverrideRow
            key={`${category.id}-${version}-${defaults}`}
            category={category}
            override={overrides.find((o) => o.categoryId === category.id)}
            defaults={prefs}
            onChanged={(next, categoryId) => onChange((list) => next ?? list.filter((o) => o.categoryId !== categoryId))}
          />
        ))}
      </ul>
    </Panel>
  );
}
