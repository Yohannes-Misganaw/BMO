"use client";

import { useState } from "react";
import { failure, LabeledInput, Panel, primaryButton, type Status, StatusLine, success } from "@/components/ui";
import { formatMinutes } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import type { Preferences } from "@/lib/types";
import type { SavePreferences } from "./settings-board";

const BLOCKS = 8;

export function FocusTimePanel({ prefs, onSave }: { prefs: Preferences; onSave: SavePreferences }) {
  const { online } = useLocalData();
  const [hours, setHours] = useState(String(Number((prefs.dailyFocusMinutes / 60).toFixed(2))));
  const [time, setTime] = useState(prefs.dailyRecommendationTime);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const blocks = Math.max(BLOCKS, Math.ceil(prefs.dailyFocusMinutes / 60));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const minutes = Math.round(Number(hours) * 60);
    if (!Number.isFinite(minutes) || minutes < 15 || minutes > 1440) {
      setStatus({ kind: "error", text: "Choose between 0.25 and 24 hours." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      await onSave({ dailyRecommendationTime: time, dailyFocusMinutes: minutes });
      setStatus(success("Saved for your next plan. To use it today, choose Plan again on Home."));
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Focus time" description="How much TaPS plans for one day">
      <p className="flex items-baseline gap-2">
        <span className="font-mono text-[2.75rem] leading-none tracking-[-0.04em]">{formatMinutes(prefs.dailyFocusMinutes)}</span>
        <span className="text-ink-2">a day</span>
      </p>
      <div aria-hidden className="flex gap-1">
        {Array.from({ length: blocks }, (_, index) => {
          const share = Math.min(1, Math.max(0, prefs.dailyFocusMinutes / 60 - index));
          return (
            <span key={index} className="h-7.5 min-w-0 flex-1 overflow-hidden rounded-[8px] bg-fill">
              <span className="block h-full bg-emerald-deep" style={{ width: `${share * 100}%` }} />
            </span>
          );
        })}
      </div>
      <form onSubmit={save} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 items-end gap-3">
          <LabeledInput
            label="Focus time, hours"
            type="number"
            min={0.25}
            max={24}
            step="any"
            required
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            className="font-mono"
          />
          <LabeledInput
            label="New plan each day at"
            type="time"
            required
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="font-mono"
          />
        </div>
        <button type="submit" disabled={busy || !online} className={`${primaryButton} self-start`}>
          Save focus time
        </button>
        <StatusLine status={status} />
      </form>
    </Panel>
  );
}
