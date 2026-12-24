"use client";

import { useEffect, useState } from "react";
import { failure, inputClass, LabeledInput, Panel, primaryButton, type Status, StatusLine, success } from "@/components/ui";
import { api } from "@/lib/api";
import { cachedApi } from "@/lib/cached";
import { formatDate } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import type { Preferences, ReviewedTask, WeeklyReview } from "@/lib/types";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function TaskList({ title, total, tasks }: { title: string; total: number; tasks: ReviewedTask[] }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-slate-900">
        {title} <span className="font-normal text-slate-500">{total}</span>
      </h3>
      <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
        {tasks.slice(0, 5).map((task) => (
          <li key={task.id} className="truncate">
            {task.title}
          </li>
        ))}
        {total > 5 && <li className="text-xs text-slate-500">and {total - Math.min(5, tasks.length)} more</li>}
      </ul>
    </div>
  );
}

function Schedule({ prefs, onSaved }: { prefs: Preferences; onSaved: (prefs: Preferences) => void }) {
  const { online } = useLocalData();
  const [day, setDay] = useState(prefs.weeklyReviewDay);
  const [time, setTime] = useState(prefs.weeklyReviewTime);
  const [status, setStatus] = useState<Status>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    try {
      const res = await api<{ preferences: Preferences }>("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ weeklyReviewDay: day, weeklyReviewTime: time }),
      });
      onSaved(res.preferences);
      void cachedApi("/api/preferences").catch(() => undefined);
      setStatus(success("Saved."));
    } catch (error) {
      setStatus(failure(error));
    }
  }

  return (
    <details className="mt-4 text-sm text-slate-600">
      <summary className="cursor-pointer">
        Arrives {DAYS[prefs.weeklyReviewDay]} at {prefs.weeklyReviewTime}
      </summary>
      <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-600">
          <span className="block text-xs font-medium">Day</span>
          <select value={day} onChange={(e) => setDay(Number(e.target.value))} className={`${inputClass} mt-1`}>
            {DAYS.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <LabeledInput label="Time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        <button type="submit" disabled={!online} className={primaryButton}>
          Save
        </button>
        <StatusLine status={status} />
      </form>
    </details>
  );
}

export function WeeklyPanel() {
  const [review, setReview] = useState<WeeklyReview | null>(null);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      cachedApi<{ review: WeeklyReview | null }>("/api/insights/weekly-review"),
      cachedApi<{ preferences: Preferences }>("/api/preferences"),
    ])
      .then(([{ data: r, savedAt }, { data: p }]) => {
        setReview(r.review);
        setPrefs(p.preferences);
        if (r.review && !r.review.readAt && !savedAt) {
          void api(`/api/insights/weekly-review/${r.review.id}/read`, { method: "POST" })
            .then(() => Promise.all([cachedApi("/api/insights/weekly-review"), cachedApi("/api/dashboard")]))
            .catch(() => undefined);
        }
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <Panel
      title="Weekly review"
      description={review ? `${formatDate(review.periodStart)} to ${formatDate(review.periodEnd)}` : undefined}
    >
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
      {!error && !prefs && <p className="text-sm text-slate-500">Loading your review…</p>}
      {prefs && !review && (
        <p className="text-sm text-slate-600">
          Your first review arrives {DAYS[prefs.weeklyReviewDay]} at {prefs.weeklyReviewTime}.
        </p>
      )}
      {review && (
        <div className="space-y-4">
          {review.summary && <p className="text-slate-800">{review.summary}</p>}
          {review.notice && <p className="text-sm text-slate-600">{review.notice}</p>}
          {review.suggestions.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-slate-900">For next week</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                {review.suggestions.map((s, index) => (
                  <li key={index}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {review.counts.completed + review.counts.deferred + review.counts.overdue > 0 && (
            <div className="grid gap-4 sm:grid-cols-3">
              <TaskList title="Completed" total={review.counts.completed} tasks={review.completed} />
              <TaskList title="Deferred" total={review.counts.deferred} tasks={review.deferred} />
              <TaskList title="Overdue" total={review.counts.overdue} tasks={review.overdue} />
            </div>
          )}
        </div>
      )}
      {prefs && <Schedule prefs={prefs} onSaved={setPrefs} />}
    </Panel>
  );
}
