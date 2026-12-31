"use client";

import { Cancel01Icon, Copy01Icon, Delete02Icon, SparklesIcon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { dangerIconButton, iconButton, Meter, Panel, primaryButton, secondaryButton, smallIconButton, suggestionButton } from "@/components/ui";
import { formatDue, formatMinutes, IMPORTANCE_LABELS, isOverdue, priorityLevel, recurrenceLabel } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import { changedFields, draftOf, newTaskEdits, type TaskDraft } from "@/lib/local/draft";
import { priorityReasons } from "@/lib/reasons";
import type { Task } from "@/lib/types";
import { Recheck } from "./recheck";
import { TaskEditor } from "./task-editor";
import { TaskReminders } from "./task-reminders";
import { TaskSteps } from "./task-steps";

const RECHECK_FIELDS = ["title", "description", "dueAt"] as const;

type OpenForm = { kind: "edit" | "duplicate"; initial: TaskDraft; seen: Record<string, string> };

function Priority({ task, now }: { task: Task; now: number }) {
  const score = Math.round(task.priorityScore);
  return (
    <div className="rounded-md bg-surface p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">Priority, {priorityLevel(task.priorityScore).label.toLowerCase()}</h3>
        <span className="font-mono text-xl leading-none">
          {score}
          <span className="sr-only"> out of 100</span>
        </span>
      </div>
      <div className="my-2.5">
        <Meter ratio={score / 100} />
      </div>
      <p className="text-sm text-ink-2">
        {task.priorityOverridden
          ? "You set this yourself, so BMO leaves it alone."
          : priorityReasons(task, now)
              .map((reason) => reason.text)
              .join(" ")}
      </p>
    </div>
  );
}

export function TaskDetails({
  task,
  now,
  knownTags,
  takeFocus,
  onToggle,
  onDelete,
  onMessage,
  onClose,
}: {
  task: Task;
  now: number;
  knownTags: string[];
  takeFocus: boolean;
  onToggle: (task: Task) => void;
  onDelete: (task: Task, byKeyboard: boolean) => void;
  onMessage: (message: string) => void;
  onClose: () => void;
}) {
  const { categories, edit } = useLocalData();
  const [form, setForm] = useState<OpenForm | null>(null);
  const [recheck, setRecheck] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const due = formatDue(task.dueAt);
  const facts = [
    task.categoryName,
    task.isCompleted ? `finished ${formatDue(task.completedAt)}` : due && `${isOverdue(task.dueAt, false) ? "was due" : "due"} ${due}`,
    formatMinutes(task.estimatedMinutes),
    `${IMPORTANCE_LABELS[task.importance - 1]!.toLowerCase()} importance`,
    recurrenceLabel(task.recurrence)?.toLowerCase(),
  ].filter(Boolean);

  useEffect(() => {
    if (takeFocus) panel.current?.focus();
  }, [takeFocus]);

  const openForm = (kind: OpenForm["kind"]) => setForm({ kind, initial: draftOf(task), seen: task.fieldTimes });

  async function saveEdit({ initial, seen }: OpenForm, after: TaskDraft) {
    const fields = changedFields(initial, after);
    setForm(null);
    if (!Object.keys(fields).length) return;
    await edit({ type: "task.update", taskId: task.id, fields, seen });
    if (!task.isCompleted && RECHECK_FIELDS.some((name) => name in fields)) {
      setRecheck("The task changed. Should BMO check its category and priority again?");
    }
  }

  async function saveCopy(draft: TaskDraft) {
    await edit(...newTaskEdits(draft));
    setForm(null);
    onMessage(`Added “${draft.title}”`);
  }

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={`Task: ${task.title}`}
      className="min-w-0 rounded-lg outline-none"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !form) onClose();
      }}
    >
      <Panel
        title={task.title}
        description={facts.join(", ")}
        actions={
          <button type="button" aria-label="Close this task" className={smallIconButton} onClick={onClose}>
            <Icon icon={Cancel01Icon} size={17} aria-hidden />
          </button>
        }
      >
        {form ? (
          <TaskEditor
            key={form.kind}
            initial={form.initial}
            suggestion={null}
            mode={form.kind === "edit" ? "edit" : "create"}
            heading={form.kind === "edit" ? "Edit task" : "Copy of this task. Change anything before saving."}
            notice={null}
            categories={categories}
            knownTags={knownTags}
            onSave={(draft) => (form.kind === "edit" ? saveEdit(form, draft) : saveCopy(draft))}
            onCancel={() => setForm(null)}
          />
        ) : (
          <>
            {task.description && <p className="break-words whitespace-pre-wrap text-ink-2">{task.description}</p>}
            {task.tags.length > 0 && (
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-semibold break-words text-cobalt-deep">
                {task.tags.map((tag) => (
                  <span key={tag} className="min-w-0">
                    #{tag}
                  </span>
                ))}
              </p>
            )}
            {!task.isCompleted && <Priority task={task} now={now} />}
            <TaskSteps task={task} />
            {!task.isCompleted && (
              <TaskReminders
                taskId={task.id}
                dueAt={task.dueAt}
                planKey={`${task.dueAt}|${task.categoryId}|${task.importance}|${task.estimatedMinutes}|${task.priorityScore}`}
              />
            )}
            {recheck && !task.isCompleted ? (
              <Recheck
                task={task}
                reason={recheck}
                onDone={(message) => {
                  setRecheck(null);
                  if (message) onMessage(message);
                }}
              />
            ) : (
              !task.isCompleted && (
                <button
                  type="button"
                  className={suggestionButton}
                  onClick={() => setRecheck("Let BMO suggest a category and importance for this task?")}
                >
                  <Icon icon={SparklesIcon} size={16} aria-hidden className="shrink-0" />
                  Ask AI to check category and priority
                </button>
              )
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={primaryButton} onClick={() => onToggle(task)}>
                {task.isCompleted ? "Mark as not done" : "Mark as done"}
              </button>
              <button type="button" className={secondaryButton} onClick={() => openForm("edit")}>
                Edit
              </button>
              <span className="ml-auto flex gap-2">
                <button type="button" aria-label="Duplicate this task" title="Duplicate" className={iconButton} onClick={() => openForm("duplicate")}>
                  <Icon icon={Copy01Icon} size={18} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label="Delete this task"
                  title="Delete"
                  className={dangerIconButton}
                  onClick={(event) => onDelete(task, event.detail === 0)}
                >
                  <Icon icon={Delete02Icon} size={18} aria-hidden />
                </button>
              </span>
            </div>
          </>
        )}
      </Panel>
    </section>
  );
}
