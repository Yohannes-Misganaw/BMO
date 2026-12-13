"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatDue } from "@/lib/format";
import type { ScheduledReminder } from "@/lib/types";

export function TaskReminders({ taskId, dueAt, version }: { taskId: string; dueAt: string | null; version: string }) {
  const [reminders, setReminders] = useState<ScheduledReminder[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!dueAt) return;
    let active = true;
    api<{ reminders: ScheduledReminder[] }>(`/api/reminders?taskId=${taskId}`)
      .then((res) => {
        if (!active) return;
        setReminders(res.reminders);
        setFailed(false);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [taskId, dueAt, version]);

  if (!dueAt) return null;
  if (failed) return <p className="text-xs text-slate-500">Couldn’t load reminders.</p>;
  if (!reminders) return null;
  if (reminders.length === 0) {
    return <p className="text-xs text-slate-500">No reminders scheduled yet. They are planned within two weeks of the deadline.</p>;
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
