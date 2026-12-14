"use client";

import { useState } from "react";
import { TaskReminders } from "@/components/task-reminders";
import { formatDue, formatMinutes, isOverdue, priorityLevel, recurrenceLabel } from "@/lib/format";
import type { Subtask, Task } from "@/lib/types";

export type SubtaskActions = {
  add: (task: Task, title: string) => Promise<boolean>;
  toggle: (task: Task, subtask: Subtask) => Promise<boolean>;
  remove: (task: Task, subtask: Subtask) => Promise<boolean>;
  moveUp: (task: Task, subtask: Subtask) => Promise<boolean>;
};

export function TaskItem({
  task,
  onToggle,
  onDelete,
  steps,
}: {
  task: Task;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
  steps: SubtaskActions;
}) {
  const [expanded, setExpanded] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [stepBusy, setStepBusy] = useState(false);
  const level = priorityLevel(task.priorityScore);
  const due = formatDue(task.dueAt);
  const overdue = isOverdue(task.dueAt, task.isCompleted);
  const estimate = formatMinutes(task.estimatedMinutes);
  const repeat = recurrenceLabel(task.recurrence);
  const doneSteps = task.subtasks.filter((s) => s.isCompleted).length;
  const totalSteps = task.subtasks.length;

  async function runStep(action: () => Promise<boolean>): Promise<boolean> {
    if (stepBusy) return false;
    setStepBusy(true);
    try {
      return await action();
    } finally {
      setStepBusy(false);
    }
  }

  async function addStep(event: React.FormEvent) {
    event.preventDefault();
    const title = newStep.trim();
    if (!title) return;
    if (await runStep(() => steps.add(task, title))) setNewStep("");
  }

  return (
    <li className="group px-4 py-3 hover:bg-slate-50">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={task.isCompleted}
          onChange={() => onToggle(task)}
          aria-label={task.isCompleted ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
          className="mt-1 size-4 shrink-0 cursor-pointer accent-indigo-600"
        />
        <div className="min-w-0 flex-1">
          <p
            className={`break-words text-sm font-medium ${task.isCompleted ? "text-slate-400 line-through" : "text-slate-900"}`}
          >
            {task.title}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            {due && (
              <span className={overdue ? "font-medium text-rose-600" : undefined}>
                {overdue ? `Overdue · ${due}` : due}
              </span>
            )}
            {repeat && <span className="text-slate-600">↻ {repeat}</span>}
            {estimate && <span>{estimate}</span>}
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{task.categoryName}</span>
            {task.tags.map((tag) => (
              <span key={tag} className="text-indigo-600">
                #{tag}
              </span>
            ))}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="flex items-center gap-1.5 rounded px-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              {totalSteps > 0 ? (
                <>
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
                </>
              ) : (
                "Add steps"
              )}
            </button>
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
          onClick={() => onDelete(task)}
          aria-label={`Delete "${task.title}"`}
          className="shrink-0 rounded px-1.5 text-sm text-slate-400 opacity-0 hover:text-rose-600 focus:opacity-100 group-hover:opacity-100"
        >
          ✕
        </button>
      </div>

      {expanded && (
        <div className="ml-7 mt-3">
          {!task.isCompleted && (
            <div className="mb-2">
              <TaskReminders
                taskId={task.id}
                dueAt={task.dueAt}
                planKey={`${task.dueAt}|${task.categoryId}|${task.importance}|${task.estimatedMinutes}|${task.priorityScore}`}
              />
            </div>
          )}
          <ol className="space-y-1" aria-busy={stepBusy}>
            {task.subtasks.map((step, index) => (
              <li key={step.id} className="group/step flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={step.isCompleted}
                  onChange={() => void runStep(() => steps.toggle(task, step))}
                  disabled={stepBusy}
                  aria-label={`Step "${step.title}" done`}
                  className="size-3.5 shrink-0 cursor-pointer accent-indigo-600"
                />
                <span className={`min-w-0 flex-1 break-words ${step.isCompleted ? "text-slate-400 line-through" : "text-slate-700"}`}>
                  {step.title}
                </span>
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => void runStep(() => steps.moveUp(task, step))}
                    disabled={stepBusy}
                    aria-label={`Move "${step.title}" up`}
                    className="rounded px-1 text-xs text-slate-400 opacity-0 hover:text-slate-700 focus:opacity-100 group-hover/step:opacity-100"
                  >
                    ↑
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runStep(() => steps.remove(task, step))}
                  disabled={stepBusy}
                  aria-label={`Delete step "${step.title}"`}
                  className="rounded px-1 text-xs text-slate-400 opacity-0 hover:text-rose-600 focus:opacity-100 group-hover/step:opacity-100"
                >
                  ✕
                </button>
              </li>
            ))}
          </ol>
          <form onSubmit={addStep} className="mt-2 flex gap-2">
            <label htmlFor={`new-step-${task.id}`} className="sr-only">
              New step for {task.title}
            </label>
            <input
              id={`new-step-${task.id}`}
              value={newStep}
              onChange={(e) => setNewStep(e.target.value)}
              maxLength={200}
              placeholder="Add a step"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm"
            />
            <button
              type="submit"
              disabled={stepBusy || !newStep.trim()}
              className="rounded-lg px-2.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50 disabled:opacity-40"
            >
              Add
            </button>
          </form>
        </div>
      )}
    </li>
  );
}
