"use client";

import { Notification01Icon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { api } from "@/lib/api";
import { formatShortDue } from "@/lib/format";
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
  if (failed) return <p className="text-sm text-ink-2">Couldn’t load reminders.</p>;
  if (!reminders) return null;
  if (reminders.length === 0) {
    return (
      <p className="text-sm text-ink-2">
        {overdue
          ? "The deadline has passed, so no more reminders are planned."
          : "No reminders scheduled yet. They are planned within two weeks of the deadline."}
      </p>
    );
  }
  const [next, ...later] = reminders;
  return (
    <div className="flex gap-3 rounded-md bg-mist p-4 text-sm">
      <Icon icon={Notification01Icon} size={18} aria-hidden className="mt-0.5 shrink-0 text-cobalt-deep" />
      <div className="min-w-0">
        <p className="font-semibold text-cobalt-deep">
          Next reminder, {formatShortDue(next!.scheduledAt)}
          {next!.status === "snoozed" && " (snoozed)"}
        </p>
        {next!.message && <p className="break-words">{next!.message}</p>}
        {later.length > 0 && (
          <p className="mt-1">
            Then{" "}
            {later.map((r) => `${formatShortDue(r.scheduledAt)}${r.status === "snoozed" ? " (snoozed)" : ""}`).join(", ")}
          </p>
        )}
      </div>
    </div>
  );
}
