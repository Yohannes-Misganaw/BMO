"use client";

import { useState } from "react";
import { primaryButton, secondaryButton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { IMPORTANCE_LABELS } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import type { Proposal, Task } from "@/lib/types";

export function Recheck({ task, reason, onDone }: { task: Task; reason: string; onDone: (message?: string) => void }) {
  const { edit, online } = useLocalData();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ proposal: Proposal; about: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { title, description, dueAt, estimatedMinutes } = task;
  const question = JSON.stringify({ title, description, dueAt, estimatedMinutes });
  const proposal = answer?.about === question ? answer.proposal : null;

  async function later() {
    await edit({ type: "task.evaluate", taskId: task.id, scope: "all" });
    onDone("TaPS will update the category and importance once the AI service can be reached.");
  }

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ proposal: Proposal }>("/api/ai/evaluate", {
        method: "POST",
        body: question,
      });
      const { categoryId, importance } = res.proposal;
      if (categoryId === task.categoryId && importance === task.importance && !task.priorityOverridden) {
        onDone("Category and importance still fit.");
      } else {
        setAnswer({ proposal: res.proposal, about: question });
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 0 || err.status === 503)) await later();
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function accept({ categoryId, importance }: Proposal) {
    await edit({ type: "task.update", taskId: task.id, fields: { categoryId, importance }, fromEvaluation: true });
    onDone("Updated.");
  }

  return (
    <div role="group" aria-label="Category and priority check" className="mt-3 rounded-lg bg-indigo-50 px-3 py-3 text-sm text-slate-800">
      {proposal ? (
        <p>
          Suggested: <strong>{proposal.categoryName}</strong>, {IMPORTANCE_LABELS[proposal.importance - 1]!.toLowerCase()} importance.
          Now: {task.categoryName}, {IMPORTANCE_LABELS[task.importance - 1]!.toLowerCase()} importance
          {task.priorityOverridden && ", priority set by you"}.
        </p>
      ) : (
        <p>{reason}</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-rose-700">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {proposal ? (
          <button type="button" className={primaryButton} onClick={() => void accept(proposal)}>
            Use suggestion
          </button>
        ) : (
          <button type="button" disabled={busy} className={primaryButton} onClick={() => void (online ? ask() : later())}>
            {busy ? "Checking…" : online ? "Check again" : "Check when back online"}
          </button>
        )}
        <button type="button" disabled={busy} className={secondaryButton} onClick={() => onDone()}>
          Keep as is
        </button>
      </div>
    </div>
  );
}
