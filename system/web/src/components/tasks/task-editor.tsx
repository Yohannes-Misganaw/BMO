"use client";

import { SparklesIcon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { ghostButton, inputClass, labelClass, primaryButton } from "@/components/ui";
import { fromLocalInputValue, IMPORTANCE_LABELS, priorityLevel, toLocalInputValue } from "@/lib/format";
import { AUTO_CATEGORY, type TaskDraft } from "@/lib/local/draft";
import type { Category, RecurrenceUnit, Suggestion } from "@/lib/types";
import { MAX_TAG_LENGTH, MAX_TAGS, splitTags, TagInput } from "./tag-input";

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

const fieldClass = (ai: boolean) => `${inputClass} w-full ${ai ? "border-emerald-deep" : ""}`;

function FieldLabel({ ai, children }: { ai: boolean; children: React.ReactNode }) {
  return (
    <span className={`flex items-center gap-1.5 ${labelClass}`}>
      {children}
      {ai && <Icon icon={SparklesIcon} size={14} role="img" aria-label="filled in by BMO" className="text-emerald-deep" />}
    </span>
  );
}

function Labeled({
  label,
  ai = false,
  className = "",
  children,
}: {
  label: string;
  ai?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <FieldLabel ai={ai}>{label}</FieldLabel>
      {children}
    </label>
  );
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
  onChange,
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
  onChange?: (draft: TaskDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const initialTagText = initial.tags.join(", ");
  const [tagText, setTagText] = useState(initialTagText);
  const [stepsText, setStepsText] = useState(initial.subtasks.join("\n"));
  const [intervalText, setIntervalText] = useState(String(initial.recurrence?.interval ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function change(fields: Partial<TaskDraft>) {
    const next = { ...draft, ...fields };
    setDraft(next);
    onChange?.(next);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (draft.dueAt && draft.dueAt !== (mode === "edit" ? initial.dueAt : null) && new Date(draft.dueAt).getTime() < Date.now()) {
      setError("The due date is in the past. Pick a later one, or leave it empty.");
      return;
    }
    if (draft.recurrence && !draft.dueAt) {
      setError("Set a due date so BMO knows when the task repeats.");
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

  const fromAi = (field: keyof Suggestion & keyof TaskDraft) => {
    const read = suggestion?.[field];
    const filled = Array.isArray(read) ? read.length > 0 : String(read ?? "").trim() !== "";
    return filled && JSON.stringify(read) === JSON.stringify(draft[field]);
  };
  const tagsFromAi = suggestion !== null && suggestion.tags.length > 0 && tagText === initialTagText;

  return (
    <form onSubmit={submit} aria-label={heading} className="@container flex flex-col gap-4">
      {!suggestion && <p className="font-semibold">{heading}</p>}
      {notice && <p className="rounded-md bg-amber-soft px-4 py-3 text-sm text-amber-deep">{notice}</p>}

      <div className="grid gap-4 @sm:grid-cols-2 @xl:grid-cols-6">
        <Labeled label="Title" ai={fromAi("title")} className="col-span-full">
          <input
            autoFocus
            value={draft.title}
            onChange={(e) => change({ title: e.target.value })}
            required
            pattern=".*\S.*"
            maxLength={200}
            className={fieldClass(fromAi("title"))}
          />
        </Labeled>
        <Labeled label="Due" ai={fromAi("dueAt")} className="col-span-full @xl:col-span-3">
          <input
            type="datetime-local"
            value={toLocalInputValue(draft.dueAt)}
            onChange={(e) => change({ dueAt: fromLocalInputValue(e.target.value) })}
            className={`${fieldClass(fromAi("dueAt"))} font-mono text-sm`}
          />
        </Labeled>
        <Labeled label="Estimated minutes" ai={fromAi("estimatedMinutes")} className="@xl:col-span-3">
          <input
            type="number"
            min={1}
            value={draft.estimatedMinutes ?? ""}
            onChange={(e) => change({ estimatedMinutes: e.target.value ? Number(e.target.value) : null })}
            className={`${fieldClass(fromAi("estimatedMinutes"))} font-mono text-sm`}
          />
        </Labeled>
        <Labeled label="Category" ai={fromAi("categoryId")} className="@xl:col-span-2">
          <select value={draft.categoryId} onChange={(e) => change({ categoryId: e.target.value })} className={fieldClass(fromAi("categoryId"))}>
            {mode === "create" && !suggestion && <option value={AUTO_CATEGORY}>Let BMO choose</option>}
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Importance" ai={fromAi("importance")} className="@xl:col-span-2">
          <select
            value={draft.importance}
            onChange={(e) => change({ importance: Number(e.target.value) })}
            className={fieldClass(fromAi("importance"))}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {IMPORTANCE_LABELS[n - 1]}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Priority" className="@xl:col-span-2">
          <select
            value={draft.priorityScore ?? ""}
            onChange={(e) => change({ priorityScore: e.target.value ? Number(e.target.value) : null })}
            className={fieldClass(false)}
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
        </Labeled>
        <div className="col-span-full flex min-w-0 flex-col gap-1.5 @xl:col-span-3">
          <FieldLabel ai={tagsFromAi}>Tags, comma separated</FieldLabel>
          <TagInput value={tagText} onChange={setTagText} known={knownTags} className={fieldClass(tagsFromAi)} />
        </div>
        <fieldset className="col-span-full min-w-0 @xl:col-span-3">
          <legend className={`mb-1.5 ${labelClass}`}>Repeats</legend>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Repeat frequency"
              value={draft.recurrence?.unit ?? "none"}
              onChange={(e) =>
                change({
                  recurrence:
                    e.target.value === "none"
                      ? null
                      : { unit: e.target.value as RecurrenceUnit, interval: clampInterval(intervalText) },
                })
              }
              className={`${inputClass} flex-1`}
            >
              <option value="none">Does not repeat</option>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
            {draft.recurrence && (
              <label className="flex items-center gap-2 text-ink-2">
                every
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={intervalText}
                  onChange={(e) => setIntervalText(e.target.value)}
                  onBlur={() => setIntervalText(String(clampInterval(intervalText)))}
                  className={`${inputClass} w-18 font-mono text-sm`}
                />
                {UNIT_LABELS[draft.recurrence.unit]}
              </label>
            )}
          </div>
        </fieldset>
        <Labeled label="Description, optional" ai={fromAi("description")} className="col-span-full">
          <textarea
            value={draft.description ?? ""}
            onChange={(e) => change({ description: e.target.value })}
            rows={2}
            maxLength={5000}
            className={fieldClass(fromAi("description"))}
          />
        </Labeled>
        {mode === "create" && (
          <Labeled label="Steps, one per line, optional" className="col-span-full">
            <textarea value={stepsText} onChange={(e) => setStepsText(e.target.value)} rows={3} className={fieldClass(false)} />
          </Labeled>
        )}
      </div>

      {error && (
        <p role="alert" className="font-semibold text-red-deep">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {suggestion && (
          <p className="mr-auto flex items-center gap-2 text-sm text-ink-2">
            <Icon icon={SparklesIcon} size={16} aria-hidden className="text-emerald-deep" />
            Filled in for you
          </p>
        )}
        <button type="button" onClick={onCancel} className={ghostButton}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? "Saving…" : mode === "edit" ? "Save changes" : "Save task"}
        </button>
      </div>
    </form>
  );
}
