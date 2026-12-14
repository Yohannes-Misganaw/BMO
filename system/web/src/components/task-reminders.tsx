"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatDue } from "@/lib/format";
import type { ScheduledReminder } from "@/lib/types";

const REFRESH_MS = 30_000;

export function TaskReminders({ taskId, dueAt, planKey }: { taskId: string; dueAt: string | null; planKey: string }) {
  const [reminders, setReminders] = useState<ScheduledReminder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const overdue = dueAt !== null && new Date(dueAt).getTime() <= checkedAt;

  useEffect(() => {
    if (!dueAt) return;
    let active = true;
    const load = () =>
      api<{ reminders: ScheduledReminder[] }>(`/api/reminders?taskId=${taskId}`)
        .then((res) => {
          if (!active) return;
          setReminders(res.reminders);
          setCheckedAt(Date.now());
          setFailed(false);
        })
        .catch(() => active && setFailed(true));
    void load();
    const poll = setInterval(() => void load(), REFRESH_MS);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [taskId, dueAt, planKey]);

  if (!dueAt) return null;
  if (failed) return <p className="text-xs text-slate-500">Couldn’t load reminders.</p>;
  if (!reminders) return null;
  if (reminders.length === 0 && overdue) {
    return <p className="text-xs text-slate-500">The deadline has passed, so no more reminders are planned.</p>;
  }
  if (reminders.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        No reminders scheduled yet. They are planned within two weeks of the deadline.
      </p>
    );
  }
  return (
    <p className="text-xs text-slate-500">
      Reminders:{" "}
      {reminders
        .map((r) => `${formatDue(r.scheduledAt)}${r.status === "snoozed" ? " (snoozed)" : ""}`)
        .join(" · ")}
    </p>
  );
}
