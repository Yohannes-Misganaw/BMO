"use client";

import { useState } from "react";
import { failure, LabeledInput, Panel, primaryButton, type Status, StatusLine, success } from "@/components/ui";
import { useLocalData } from "@/lib/local/context";
import type { Preferences } from "@/lib/types";
import { WEEKDAYS } from "@/lib/weekdays";
import type { SavePreferences } from "./settings-board";

const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];

export function ReviewDayPanel({ prefs, onSave }: { prefs: Preferences; onSave: SavePreferences }) {
  const { online } = useLocalData();
  const [day, setDay] = useState(prefs.weeklyReviewDay);
  const [time, setTime] = useState(prefs.weeklyReviewTime);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      await onSave({ weeklyReviewDay: day, weeklyReviewTime: time });
      setStatus(success(`Saved. Your review is ready every ${WEEKDAYS[day]} at ${time}.`));
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Weekly review" description="When it is ready for you" className="flex-1">
      <form onSubmit={save} className="flex flex-col gap-3">
        <fieldset className="grid grid-cols-7 gap-1 sm:gap-1.5">
          <legend className="sr-only">Day of the weekly review</legend>
          {MONDAY_FIRST.map((index) => (
            <label
              key={index}
              className="grid min-h-12 min-w-0 cursor-pointer place-items-center rounded-[14px] bg-surface text-sm font-semibold has-checked:bg-ink has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt"
            >
              <input
                type="radio"
                name="review-day"
                value={index}
                checked={day === index}
                onChange={() => setDay(index)}
                aria-label={WEEKDAYS[index]}
                className="sr-only"
              />
              <span aria-hidden>{WEEKDAYS[index]!.slice(0, 3)}</span>
            </label>
          ))}
        </fieldset>
        <LabeledInput label="Time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} className="font-mono" />
        <button type="submit" disabled={busy || !online} className={`${primaryButton} self-start`}>
          Save review time
        </button>
        <StatusLine status={status} />
      </form>
    </Panel>
  );
}
