"use client";

import { useState } from "react";
import { newId } from "@/lib/ids";
import { useLocalData } from "@/lib/local/context";
import type { Subtask, Task } from "@/lib/types";

const MAX_STEPS = 100;
const iconButton = "rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-200 hover:text-slate-900";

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
    <li className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={step.isCompleted}
        onChange={() =>
          void edit({ type: "step.update", taskId: task.id, stepId: step.id, fields: { isCompleted: !step.isCompleted } })
        }
        aria-label={`Step "${step.title}" done`}
        className="size-4 shrink-0 cursor-pointer accent-indigo-600"
      />
      {draft === null ? (
        <span
          className={`min-w-0 flex-1 break-words ${step.isCompleted ? "text-slate-500 line-through" : "text-slate-700"}`}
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
            if (e.key === "Escape") setDraft(null);
          }}
          className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-sm"
        />
      )}
      {index > 0 && (
        <button type="button" onClick={moveUp} aria-label={`Move "${step.title}" up`} className={iconButton}>
          ↑
        </button>
      )}
      <button type="button" onClick={() => setDraft(step.title)} aria-label={`Rename "${step.title}"`} className={iconButton}>
        Rename
      </button>
      <button
        type="button"
        onClick={() => void edit({ type: "step.delete", taskId: task.id, stepId: step.id })}
        aria-label={`Delete step "${step.title}"`}
        className={iconButton}
      >
        ✕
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

  return (
    <>
      <ol className="space-y-1">
        {task.subtasks.map((step, index) => (
          <Step key={step.id} task={task} step={step} index={index} />
        ))}
      </ol>
      {full ? (
        <p className="mt-2 text-xs text-slate-600">A task can have at most {MAX_STEPS} steps.</p>
      ) : (
        <form onSubmit={add} className="mt-2 flex gap-2">
          <input
            aria-label={`New step for ${task.title}`}
            value={newStep}
            onChange={(e) => setNewStep(e.target.value)}
            maxLength={200}
            placeholder="Add a step"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={!newStep.trim()}
            className="rounded-lg px-2.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
          >
            Add
          </button>
        </form>
      )}
    </>
  );
}
