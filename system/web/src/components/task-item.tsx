"use client";

import { formatDue, formatMinutes, isOverdue, priorityLevel } from "@/lib/format";
import type { Task } from "@/lib/types";

export function TaskItem({
  task,
  onToggle,
  onDelete,
}: {
  task: Task;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
}) {
  const level = priorityLevel(task.priorityScore);
  const due = formatDue(task.dueAt);
  const overdue = isOverdue(task.dueAt, task.isCompleted);
  const estimate = formatMinutes(task.estimatedMinutes);

  return (
    <li className="group flex items-start gap-3 px-4 py-3 hover:bg-slate-50">
      <input
        type="checkbox"
        checked={task.isCompleted}
        onChange={() => onToggle(task)}
        aria-label={task.isCompleted ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
        className="mt-1 size-4 shrink-0 cursor-pointer accent-indigo-600"
      />
      <div className="min-w-0 flex-1">
        <p className={`break-words text-sm font-medium ${task.isCompleted ? "text-slate-400 line-through" : "text-slate-900"}`}>
          {task.title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          {due && <span className={overdue ? "font-medium text-rose-600" : undefined}>{overdue ? `Overdue · ${due}` : due}</span>}
          {estimate && <span>{estimate}</span>}
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{task.categoryName}</span>
          {task.tags.map((tag) => (
            <span key={tag} className="text-indigo-600">
              #{tag}
            </span>
          ))}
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
    </li>
  );
}
