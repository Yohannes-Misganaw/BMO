"use client";

import { ReloadIcon } from "@hugeicons/core-free-icons";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { TaskCheck } from "@/components/tasks/task-row";
import { linkClass, Panel, smallButton } from "@/components/ui";
import { formatDue, formatMinutes, formatShortDue, isOverdue } from "@/lib/format";
import { plannedMinutes } from "@/lib/home";
import { useLocalData } from "@/lib/local/context";
import { tasksHref } from "@/lib/tasks-url";
import type { DailyRecommendation, Task } from "@/lib/types";

export type PlanItem = { task: Task; rationale: string | null };

const STEP_COLORS = ["bg-emerald-deep", "bg-magenta", "bg-cobalt", "bg-amber", "bg-ink"];

function reasonFor({ task, rationale }: PlanItem): string | null {
  if (task.isCompleted && task.completedAt) return `Finished, ${formatShortDue(task.completedAt)}`;
  if (rationale) return rationale;
  if (!task.dueAt) return null;
  return `${isOverdue(task.dueAt, false) ? "Overdue since" : "Due"} ${formatDue(task.dueAt)}`;
}

function FocusTime({ items, budgetMinutes }: { items: PlanItem[]; budgetMinutes: number }) {
  const timed = items.map(({ task }, index) => ({ step: index + 1, minutes: plannedMinutes(task) }));
  const planned = timed.reduce((sum, part) => sum + part.minutes, 0);
  const free = Math.max(0, budgetMinutes - planned);
  return (
    <div className="mt-auto rounded-md bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-sm font-semibold">
          Focus time{" "}
          <Link href="/settings" className={`ml-1 ${linkClass}`}>
            Change
            <span className="sr-only"> your focus time</span>
          </Link>
        </h3>
        <p className="font-mono">
          <span className="text-xl leading-none">{formatMinutes(planned) ?? "0 h"}</span>{" "}
          <span className="text-ink-2">/ {formatMinutes(budgetMinutes)}</span>
        </p>
      </div>
      <div aria-hidden className="mt-3 flex gap-1 text-xs font-semibold text-ink-2">
        {timed.map(({ step, minutes }) => (
          <span key={step} className="min-w-0" style={{ flex: `${minutes} 1 0` }}>
            <span className={`block h-3 rounded-full ${STEP_COLORS[(step - 1) % STEP_COLORS.length]}`} />
            <span className="mt-1.5 block">{step}</span>
          </span>
        ))}
        {free > 0 && (
          <span className="min-w-0" style={{ flex: `${free} 1 0` }}>
            <span className="block h-3 rounded-full bg-fill" />
            <span className="mt-1.5 block truncate">Free</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function FocusPanel({
  recommendation,
  items,
  anyDueSoon,
  generating,
  error,
  onRegenerate,
  onToggle,
  className,
}: {
  recommendation: DailyRecommendation | null;
  items: PlanItem[];
  anyDueSoon: boolean;
  generating: boolean;
  error: string | null;
  onRegenerate: () => void;
  onToggle: (task: Task) => void;
  className: string;
}) {
  const { online } = useLocalData();
  const outdated = recommendation !== null && items.length === 0 && anyDueSoon;
  const notice = outdated
    ? `Your tasks changed after this plan was made. ${online ? "Plan again to include them." : "Plan again once you are online."}`
    : recommendation?.notice;
  const next = items.findIndex(({ task }) => !task.isCompleted);

  return (
    <Panel
      title="Today’s focus"
      description={recommendation && `Planned ${formatShortDue(recommendation.generatedAt)} from your deadlines and focus time`}
      className={className}
      actions={
        <button type="button" onClick={onRegenerate} disabled={generating || !online} className={smallButton}>
          <Icon icon={ReloadIcon} size={15} aria-hidden />
          {generating ? "Planning…" : "Plan again"}
        </button>
      }
    >
      {error && (
        <p role="alert" className="rounded-md bg-red-soft px-4 py-3 text-sm text-red-deep">
          {error}
        </p>
      )}
      {notice && <p className="rounded-md bg-amber-soft px-4 py-3 text-sm text-amber-deep">{notice}</p>}
      {!recommendation && (
        <p className="text-ink-2">{generating ? "Planning your day…" : online ? "No plan yet." : "Your plan needs a connection."}</p>
      )}
      {items.length > 0 && (
        <ol className="space-y-2.5">
          {items.map((item, index) => {
            const { task } = item;
            const reason = reasonFor(item);
            const isNext = index === next;
            return (
              <li
                key={task.id}
                className={`relative flex items-center gap-3.5 rounded-md border-[1.5px] bg-surface px-4 py-3.5 ${
                  isNext ? "border-emerald shadow-[0_10px_26px_-14px_rgb(11_122_59/0.5)]" : "border-transparent shadow-card"
                }`}
              >
                <span
                  aria-hidden
                  className={`grid size-8.5 shrink-0 place-items-center rounded-[11px] font-mono text-sm ${isNext ? "bg-mint text-emerald-deep" : "bg-fill"}`}
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className={`leading-tight font-semibold break-words ${task.isCompleted ? "text-ink-2 line-through" : ""}`}>
                    <Link href={tasksHref({ task: task.id })} className="after:absolute after:inset-0 after:rounded-md">
                      {task.title}
                    </Link>
                  </h3>
                  {reason && <p className="mt-0.75 text-sm break-words text-ink-2">{reason}</p>}
                </div>
                {task.estimatedMinutes && (
                  <span className="shrink-0 font-mono text-sm text-ink-2">{formatMinutes(task.estimatedMinutes)}</span>
                )}
                <TaskCheck task={task} onToggle={onToggle} />
              </li>
            );
          })}
        </ol>
      )}
      {recommendation && items.length > 0 && <FocusTime items={items} budgetMinutes={recommendation.budgetMinutes} />}
    </Panel>
  );
}
