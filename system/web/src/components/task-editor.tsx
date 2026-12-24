"use client";

import { useState } from "react";
import { MAX_TAG_LENGTH, MAX_TAGS, splitTags, TagInput } from "@/components/tag-input";
import { fromLocalInputValue, IMPORTANCE_LABELS, priorityLevel, toLocalInputValue } from "@/lib/format";
import { AUTO_CATEGORY, type TaskDraft } from "@/lib/local/draft";
import type { Category, RecurrenceUnit, Suggestion } from "@/lib/types";

const PRIORITIES = [
  { value: 90, label: "High" },
  { value: 55, label: "Medium" },
  { value: 20, label: "Low" },
];

const UNIT_LABELS: Record<RecurrenceUnit, string> = { day: "day(s)", week: "week(s)", month: "month(s)" };
const MAX_STEPS = 100;
const MAX_STEP_LENGTH = 200;

function clampInterval(text: string): number {
  return Math.min(365, Math.max(1, Math.round(Number(text)) || 1));
}

export function TaskEditor({
  initial,
  suggestion,
  heading,
  mode = "create",
  categories,
  knownTags,
  notice,
  onSave,
  onCancel,
}: {
  initial: TaskDraft;
  suggestion: Suggestion | null;
  heading: string;
  mode?: "create" | "edit";
  categories: Category[];
  knownTags: string[];
  notice: string | null;
  onSave: (draft: TaskDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const initialTagText = initial.tags.join(", ");
  const [tagText, setTagText] = useState(initialTagText);
  const [stepsText, setStepsText] = useState(initial.subtasks.join("\n"));
  const [intervalText, setIntervalText] = useState(String(initial.recurrence?.interval ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (draft.dueAt && draft.dueAt !== (mode === "edit" ? initial.dueAt : null) && new Date(draft.dueAt).getTime() < Date.now()) {
      setError("The due date is in the past. Pick a later one, or leave it empty.");
      return;
    }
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
    const tags = tagText === initialTagText ? initial.tags : splitTags(tagText);
    if (tags.length > MAX_TAGS || tags.some((t) => t.length > MAX_TAG_LENGTH)) {
      setError(`Use at most ${MAX_TAGS} tags of up to ${MAX_TAG_LENGTH} characters.`);
      return;
    }
    const recurrence = draft.recurrence ? { ...draft.recurrence, interval: clampInterval(intervalText) } : null;
    setBusy(true);
    setError(null);
    try {
      const title = draft.title.trim();
      await onSave({ ...draft, title, description: draft.description?.trim() || null, recurrence, tags, subtasks });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const level = suggestion ? priorityLevel(suggestion.priorityScore) : null;

  return (
    <form onSubmit={submit} aria-label={heading} className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-700">
          {heading}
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
            autoFocus
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            required
            pattern=".*\S.*"
            maxLength={200}
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-xs font-medium text-slate-600">Description (optional)</span>
          <textarea
            value={draft.description ?? ""}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            rows={2}
            maxLength={5000}
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Due</span>
          <input
            type="datetime-local"
            value={toLocalInputValue(draft.dueAt)}
            onChange={(e) => setDraft({ ...draft, dueAt: fromLocalInputValue(e.target.value) })}
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Estimated minutes</span>
          <input
            type="number"
            min={1}
            value={draft.estimatedMinutes ?? ""}
            onChange={(e) => setDraft({ ...draft, estimatedMinutes: e.target.value ? Number(e.target.value) : null })}
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Category</span>
          <select
            value={draft.categoryId}
            onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          >
            {mode === "create" && !suggestion && <option value={AUTO_CATEGORY}>Let TaPS choose</option>}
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
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {IMPORTANCE_LABELS[n - 1]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="text-xs font-medium text-slate-600">Priority</span>
          <select
            value={draft.priorityScore ?? ""}
            onChange={(e) => setDraft({ ...draft, priorityScore: e.target.value ? Number(e.target.value) : null })}
            className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
          >
            <option value="">Automatic</option>
            {initial.priorityScore !== null && !PRIORITIES.some((p) => p.value === initial.priorityScore) && (
              <option value={initial.priorityScore}>
                {priorityLevel(initial.priorityScore).label} ({Math.round(initial.priorityScore)})
              </option>
            )}
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                Always {p.label.toLowerCase()}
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
              className="rounded-lg border border-slate-500 bg-white px-3 py-2"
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
                  className="w-20 rounded-lg border border-slate-500 bg-white px-3 py-2"
                />
                {UNIT_LABELS[draft.recurrence.unit]}
              </label>
            )}
          </div>
        </fieldset>
        {mode === "create" && (
          <label className="sm:col-span-2">
            <span className="text-xs font-medium text-slate-600">Steps (one per line, optional)</span>
            <textarea
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
              rows={3}
              className="mt-1 block w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm"
            />
          </label>
        )}
        <div className="sm:col-span-2">
          <span className="text-xs font-medium text-slate-600">Tags (comma separated)</span>
          <TagInput value={tagText} onChange={setTagText} known={knownTags} />
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          {busy ? "Saving…" : mode === "edit" ? "Save changes" : "Save task"}
        </button>
      </div>
    </form>
  );
}
