"use client";

import { useState } from "react";
import { fromLocalInputValue, priorityLevel, toLocalInputValue } from "@/lib/format";
import type { Category, Recurrence, RecurrenceUnit, Suggestion } from "@/lib/types";

export type TaskDraft = {
  title: string;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  categoryId: string;
  tags: string[];
  description: string | null;
  recurrence: Recurrence | null;
  subtasks: string[];
};

const UNIT_LABELS: Record<RecurrenceUnit, string> = { day: "day(s)", week: "week(s)", month: "month(s)" };
const MAX_STEPS = 100;
const MAX_STEP_LENGTH = 200;

function clampInterval(text: string): number {
  return Math.min(365, Math.max(1, Math.round(Number(text)) || 1));
}

export function TaskEditor({
  initial,
  suggestion,
  categories,
  notice,
  onSave,
  onCancel,
}: {
  initial: TaskDraft;
  suggestion: Suggestion | null;
  categories: Category[];
  notice: string | null;
  onSave: (draft: TaskDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [tagText, setTagText] = useState(initial.tags.join(", "));
  const [stepsText, setStepsText] = useState(initial.subtasks.join("\n"));
  const [intervalText, setIntervalText] = useState(String(initial.recurrence?.interval ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (draft.recurrence && !draft.dueAt) {
      setError("Set a due date so TaPS knows when the task repeats.");
      return;
    }
    const subtasks = stepsText
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean);
    if (subtasks.length > MAX_STEPS) {
      setError(`A task can have at most ${MAX_STEPS} steps; you have ${subtasks.length}.`);
      return;
    }
    const longStep = subtasks.findIndex((t) => t.length > MAX_STEP_LENGTH);
    if (longStep >= 0) {
      setError(`Step ${longStep + 1} is longer than ${MAX_STEP_LENGTH} characters. Shorten it or split it into two.`);
      return;
    }
    const recurrence = draft.recurrence ? { ...draft.recurrence, interval: clampInterval(intervalText) } : null;
    setBusy(true);
    setError(null);
    try {
      const tags = tagText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await onSave({ ...draft, recurrence, tags, subtasks });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const level = suggestion ? priorityLevel(suggestion.priorityScore) : null;

  return (
    <form onSubmit={submit} className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-700">
          {suggestion ? "Here is what I understood. Adjust anything before saving." : "New task"}
        </p>
        {suggestion && level && (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${level.className}`}>
            {level.label} priority · {Math.round(suggestion.priorityScore)}
          </span>
        )}
      </div>
      {notice && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{notice}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="text-xs font-medium text-slate-600">Title</span>
          <input
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            required
            maxLength={200}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Due</span>
          <input
            type="datetime-local"
            value={toLocalInputValue(draft.dueAt)}
            onChange={(e) => setDraft({ ...draft, dueAt: fromLocalInputValue(e.target.value) })}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Estimated minutes</span>
          <input
            type="number"
            min={1}
            value={draft.estimatedMinutes ?? ""}
            onChange={(e) => setDraft({ ...draft, estimatedMinutes: e.target.value ? Number(e.target.value) : null })}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Category</span>
          <select
            value={draft.categoryId}
            onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Importance</span>
          <select
            value={draft.importance}
            onChange={(e) => setDraft({ ...draft, importance: Number(e.target.value) })}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {["Trivial", "Low", "Normal", "High", "Critical"][n - 1]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="sm:col-span-2">
          <legend className="text-xs font-medium text-slate-600">Repeats</legend>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <select
              aria-label="Repeat frequency"
              value={draft.recurrence?.unit ?? "none"}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  recurrence:
                    e.target.value === "none"
                      ? null
                      : { unit: e.target.value as RecurrenceUnit, interval: clampInterval(intervalText) },
                })
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              <option value="none">Does not repeat</option>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
            {draft.recurrence && (
              <label className="flex items-center gap-2 text-slate-600">
                every
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={intervalText}
                  onChange={(e) => setIntervalText(e.target.value)}
                  onBlur={() => setIntervalText(String(clampInterval(intervalText)))}
                  className="w-20 rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
                {UNIT_LABELS[draft.recurrence.unit]}
              </label>
            )}
          </div>
        </fieldset>
        <label className="sm:col-span-2">
          <span className="text-xs font-medium text-slate-600">Steps (one per line, optional)</span>
          <textarea
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            rows={3}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-xs font-medium text-slate-600">Tags (comma separated)</span>
          <input
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </label>
      </div>

      {error && <p className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save task"}
        </button>
      </div>
    </form>
  );
}
