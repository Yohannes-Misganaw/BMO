"use client";

import { Add01Icon, ArrowUp02Icon, Cancel01Icon, PencilEdit01Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { inputClass, smallIconButton } from "@/components/ui";
import { newId } from "@/lib/ids";
import { useLocalData } from "@/lib/local/context";
import type { Subtask, Task } from "@/lib/types";

const MAX_STEPS = 100;

function Step({ task, step, index }: { task: Task; step: Subtask; index: number }) {
  const { edit } = useLocalData();
  const [draft, setDraft] = useState<string | null>(null);

  function moveUp() {
    const ids = task.subtasks.map((s) => s.id);
    [ids[index - 1], ids[index]] = [ids[index]!, ids[index - 1]!];
    void edit({ type: "steps.order", taskId: task.id, ids });
  }

  function rename() {
    const title = draft?.trim();
    setDraft(null);
    if (title && title !== step.title) {
      void edit({ type: "step.update", taskId: task.id, stepId: step.id, fields: { title } });
    }
  }

  return (
    <li className="flex min-h-9 items-center gap-1 text-sm">
      <input
        type="checkbox"
        checked={step.isCompleted}
        onChange={() =>
          void edit({ type: "step.update", taskId: task.id, stepId: step.id, fields: { isCompleted: !step.isCompleted } })
        }
        aria-label={`Step "${step.title}" done`}
        className="check size-5"
      />
      {draft === null ? (
        <span
          className={`ml-1.5 min-w-0 flex-1 break-words ${step.isCompleted ? "text-ink-2 line-through" : ""}`}
        >
          {step.title}
        </span>
      ) : (
        <input
          autoFocus
          value={draft}
          maxLength={200}
          aria-label={`New name for "${step.title}"`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter") rename();
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setDraft(null);
          }}
          className={`${inputClass} ml-1.5 flex-1`}
        />
      )}
      {index > 0 && (
        <button type="button" onClick={moveUp} aria-label={`Move "${step.title}" up`} className={smallIconButton}>
          <Icon icon={ArrowUp02Icon} size={15} aria-hidden />
        </button>
      )}
      <button type="button" onClick={() => setDraft(step.title)} aria-label={`Rename "${step.title}"`} className={smallIconButton}>
        <Icon icon={PencilEdit01Icon} size={14} aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => void edit({ type: "step.delete", taskId: task.id, stepId: step.id })}
        aria-label={`Delete step "${step.title}"`}
        className={smallIconButton}
      >
        <Icon icon={Cancel01Icon} size={15} aria-hidden />
      </button>
    </li>
  );
}

export function TaskSteps({ task }: { task: Task }) {
  const { edit } = useLocalData();
  const [newStep, setNewStep] = useState("");
  const full = task.subtasks.length >= MAX_STEPS;

  function add(event: React.FormEvent) {
    event.preventDefault();
    const title = newStep.trim();
    if (!title) return;
    void edit({ type: "step.add", taskId: task.id, stepId: newId(), title });
    setNewStep("");
  }

  const done = task.subtasks.filter((s) => s.isCompleted).length;

  return (
    <div className="rounded-md bg-surface p-4">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">Steps</h3>
        {task.subtasks.length > 0 && (
          <span className="font-mono text-sm text-ink-2">
            {done} / {task.subtasks.length}
            <span className="sr-only"> done</span>
          </span>
        )}
      </div>
      <ol>
        {task.subtasks.map((step, index) => (
          <Step key={step.id} task={task} step={step} index={index} />
        ))}
      </ol>
      {full ? (
        <p className="mt-2 text-sm text-ink-2">A task can have at most {MAX_STEPS} steps.</p>
      ) : (
        <form onSubmit={add} className="mt-1.5 flex items-center gap-2">
          <input
            aria-label={`New step for ${task.title}`}
            value={newStep}
            onChange={(e) => setNewStep(e.target.value)}
            maxLength={200}
            placeholder="Add a step"
            className={`${inputClass} flex-1`}
          />
          <button type="submit" aria-label="Add this step" disabled={!newStep.trim()} className={smallIconButton}>
            <Icon icon={Add01Icon} size={18} aria-hidden />
          </button>
        </form>
      )}
    </div>
  );
}
