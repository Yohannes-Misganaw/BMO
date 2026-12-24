import { Badge } from "@/components/ui";
import { formatMinutes, formatShortDue, formatTime, isOverdue, priorityLevel, recurrenceLabel } from "@/lib/format";
import type { Task } from "@/lib/types";

export const rowButtonId = (taskId: string) => `open-${taskId}`;

export function TaskCheck({ task, onToggle }: { task: Task; onToggle: (task: Task) => void }) {
  return (
    <input
      type="checkbox"
      className="check relative z-1"
      checked={task.isCompleted}
      onChange={() => onToggle(task)}
      aria-label={task.isCompleted ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
    />
  );
}

export function TaskRow({
  task,
  timeOnly = false,
  brief = false,
  selected = false,
  waiting = false,
  onToggle,
  onOpen,
}: {
  task: Task;
  timeOnly?: boolean;
  brief?: boolean;
  selected?: boolean;
  waiting?: boolean;
  onToggle: (task: Task) => void;
  onOpen: (task: Task) => void;
}) {
  const level = priorityLevel(task.priorityScore);
  const overdue = isOverdue(task.dueAt, task.isCompleted);
  const when = task.isCompleted ? task.completedAt : task.dueAt;
  const extras = [
    recurrenceLabel(task.recurrence),
    task.subtasks.length > 0 && `${task.subtasks.filter((s) => s.isCompleted).length} of ${task.subtasks.length} steps`,
    ...task.tags.map((tag) => `#${tag}`),
    task.aiPending && "AI details to follow",
    waiting && "Waiting to sync",
  ].filter(Boolean);

  return (
    <li
      className={`relative flex items-center gap-3.5 rounded-md bg-surface px-4 py-3.25 shadow-card ${
        selected ? "ring-2 ring-ink" : "hover:ring-1 hover:ring-control"
      }`}
    >
      <TaskCheck task={task} onToggle={onToggle} />
      <div className="min-w-0 flex-1">
        <button
          id={rowButtonId(task.id)}
          type="button"
          aria-current={selected ? "true" : undefined}
          onClick={() => onOpen(task)}
          className={`max-w-full text-left leading-tight font-semibold break-words after:absolute after:inset-0 after:rounded-md ${
            task.isCompleted ? "text-ink-2 line-through" : ""
          }`}
        >
          {task.title}
        </button>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm text-ink-2">
          {when && (
            <span className={`font-mono text-xs ${overdue ? "font-medium text-red-deep" : ""}`}>
              <span className="sr-only">{task.isCompleted ? "Finished " : overdue ? "Overdue, due " : "Due "}</span>
              {timeOnly ? formatTime(when) : formatShortDue(when)}
            </span>
          )}
          {task.estimatedMinutes && <span className="font-mono text-xs">{formatMinutes(task.estimatedMinutes)}</span>}
          {!brief && <span>{task.categoryName}</span>}
          {!brief &&
            extras.map((extra) => (
              <span key={String(extra)} className="min-w-0 font-semibold break-words text-cobalt-deep">
                {extra}
              </span>
            ))}
        </p>
      </div>
      {!task.isCompleted && (
        <Badge tone={level.tone}>
          {level.label}
          <span className="sr-only"> priority</span>
        </Badge>
      )}
    </li>
  );
}
