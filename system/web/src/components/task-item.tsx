"use client";

import { useState } from "react";
import { Recheck } from "@/components/recheck";
import { TaskEditor } from "@/components/task-editor";
import { TaskReminders } from "@/components/task-reminders";
import { TaskSteps } from "@/components/task-steps";
import { formatDue, formatMinutes, isOverdue, priorityLevel, recurrenceLabel } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import { changedFields, draftOf, newTaskEdits, type TaskDraft } from "@/lib/local/draft";
import type { Task } from "@/lib/types";

const RECHECK_FIELDS = ["title", "description", "dueAt"] as const;
const actionButton = "rounded-lg px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50";

type OpenForm = { kind: "edit" | "duplicate"; initial: TaskDraft; seen: Record<string, string> };

export function TaskItem({
  task,
  knownTags,
  onToggle,
  onDelete,
  onMessage,
}: {
  task: Task;
  knownTags: string[];
  onToggle: (task: Task) => void;
  onDelete: (task: Task, byKeyboard: boolean) => void;
  onMessage: (message: string) => void;
}) {
  const { categories, edit } = useLocalData();
  const [expanded, setExpanded] = useState(false);
  const [form, setForm] = useState<OpenForm | null>(null);
  const [recheck, setRecheck] = useState<string | null>(null);
  const level = priorityLevel(task.priorityScore);
  const due = formatDue(task.dueAt);
  const overdue = isOverdue(task.dueAt, task.isCompleted);
  const estimate = formatMinutes(task.estimatedMinutes);
  const repeat = recurrenceLabel(task.recurrence);
  const doneSteps = task.subtasks.filter((s) => s.isCompleted).length;
  const totalSteps = task.subtasks.length;
  const detailsId = `task-${task.id}`;

  const openForm = (kind: OpenForm["kind"]) => setForm({ kind, initial: draftOf(task), seen: task.fieldTimes });

  async function saveEdit({ initial, seen }: OpenForm, after: TaskDraft) {
    const fields = changedFields(initial, after);
    setForm(null);
    if (!Object.keys(fields).length) return;
    await edit({ type: "task.update", taskId: task.id, fields, seen });
    if (!task.isCompleted && RECHECK_FIELDS.some((name) => name in fields)) {
      setRecheck("The task changed. Should TaPS check its category and priority again?");
    }
  }

  async function saveCopy(draft: TaskDraft) {
    await edit(...newTaskEdits(draft));
    setForm(null);
    onMessage(`Added “${draft.title}”`);
  }

  return (
    <li className="px-4 py-3 hover:bg-slate-50">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={task.isCompleted}
          onChange={() => onToggle(task)}
          aria-label={task.isCompleted ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-indigo-600"
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={detailsId}
            className={`max-w-full break-words text-left text-sm font-medium ${
              task.isCompleted ? "text-slate-500 line-through" : "text-slate-900"
            }`}
          >
            {task.title}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            {due && (
              <span className={overdue ? "font-medium text-rose-700" : undefined}>
                {overdue ? `Overdue · ${due}` : due}
              </span>
            )}
            {repeat && <span>↻ {repeat}</span>}
            {estimate && <span>{estimate}</span>}
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{task.categoryName}</span>
            {task.tags.map((tag) => (
              <span key={tag} className="text-indigo-700">
                #{tag}
              </span>
            ))}
            {totalSteps > 0 && (
              <span className="flex items-center gap-1.5">
                <span
                  className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200"
                  role="progressbar"
                  aria-label="Steps completed"
                  aria-valuemin={0}
                  aria-valuemax={totalSteps}
                  aria-valuenow={doneSteps}
                >
                  <span
                    className="block h-full rounded-full bg-indigo-500"
                    style={{ width: `${(doneSteps / totalSteps) * 100}%` }}
                  />
                </span>
                {doneSteps}/{totalSteps} steps
              </span>
            )}
            {task.aiPending && <span className="text-indigo-700">AI details to follow</span>}
          </div>
        </div>
        {!task.isCompleted && (
          <span
            title={`Priority score ${task.priorityScore}${task.priorityOverridden ? " (set manually)" : ""}`}
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${level.className}`}
          >
            {level.label}
          </span>
        )}
        <button
          type="button"
          onClick={(event) => onDelete(task, event.detail === 0)}
          aria-label={`Delete "${task.title}"`}
          className="shrink-0 rounded px-1.5 py-0.5 text-sm text-slate-500 hover:bg-rose-50 hover:text-rose-700"
        >
          ✕
        </button>
      </div>

      {recheck && !task.isCompleted && (
        <Recheck
          task={task}
          reason={recheck}
          onDone={(message) => {
            setRecheck(null);
            if (message) onMessage(message);
          }}
        />
      )}

      <div id={detailsId} hidden={!expanded} className="ml-8 mt-2">
        {expanded && !form && (
          <div className="space-y-2">
            {task.description && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{task.description}</p>}
            <div className="-ml-2 flex flex-wrap gap-1">
              <button type="button" className={actionButton} onClick={() => openForm("edit")}>
                Edit
              </button>
              <button type="button" className={actionButton} onClick={() => openForm("duplicate")}>
                Duplicate
              </button>
              {!task.isCompleted && (
                <button
                  type="button"
                  className={actionButton}
                  onClick={() => setRecheck("Let TaPS suggest a category and importance for this task?")}
                >
                  Ask AI again
                </button>
              )}
            </div>
            {!task.isCompleted && (
              <TaskReminders
                taskId={task.id}
                dueAt={task.dueAt}
                planKey={`${task.dueAt}|${task.categoryId}|${task.importance}|${task.estimatedMinutes}|${task.priorityScore}`}
              />
            )}
            <TaskSteps task={task} />
          </div>
        )}
        {expanded && form && (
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
        )}
      </div>
    </li>
  );
}
