"use client";

import { Undo03Icon } from "@hugeicons/core-free-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { smallButton } from "@/components/ui";
import { formatDue } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import type { Task } from "@/lib/types";

const UNDO_MS = 6000;
const MESSAGE_MS = 5000;
const MINUTE_MS = 60_000;
const toast =
  "fixed inset-x-0 bottom-6 z-30 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-4 rounded-full bg-ink py-2 text-white shadow-float";

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(handle);
  }, []);
  return now;
}

export function useTaskActions() {
  const { tasks, edit } = useLocalData();
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);
  const [focusUndo, setFocusUndo] = useState(false);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<Task | null>(null);

  const present = useMemo(() => {
    if (!removing) return tasks;
    return new Map([...tasks].filter(([id]) => id !== removing.id));
  }, [tasks, removing]);

  const commitDelete = useCallback(() => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = null;
    const task = waiting.current;
    waiting.current = null;
    if (task) void edit({ type: "task.delete", taskId: task.id });
    setRemoving(null);
  }, [edit]);

  const latestCommit = useRef(commitDelete);
  useEffect(() => {
    latestCommit.current = commitDelete;
  }, [commitDelete]);
  useEffect(() => {
    const finish = () => latestCommit.current();
    window.addEventListener("pagehide", finish);
    return () => {
      window.removeEventListener("pagehide", finish);
      finish();
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const handle = setTimeout(() => setMessage(null), MESSAGE_MS);
    return () => clearTimeout(handle);
  }, [message]);

  function holdDelete() {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = null;
  }

  function scheduleDelete() {
    holdDelete();
    if (waiting.current) commitTimer.current = setTimeout(commitDelete, UNDO_MS);
  }

  function requestDelete(task: Task, byKeyboard: boolean) {
    commitDelete();
    waiting.current = task;
    setRemoving(task);
    setMessage(null);
    setFocusUndo(byKeyboard);
    scheduleDelete();
  }

  function undoDelete() {
    holdDelete();
    waiting.current = null;
    setRemoving(null);
  }

  function toggle(task: Task) {
    const isCompleted = !task.isCompleted;
    void edit({ type: "task.update", taskId: task.id, fields: { isCompleted } });
    const done = task.recurrence ? `Done. “${task.title}” will come back on its next date.` : `Done: “${task.title}”`;
    setMessage(isCompleted ? done : null);
  }

  const toasts = (
    <>
      {message && !removing && (
        <p role="status" className={`${toast} min-h-12 px-6`}>
          <span className="truncate">{message}</span>
        </p>
      )}
      {removing && (
        <div role="status" className={`${toast} pr-2 pl-6`}>
          <span className="truncate">
            Deleted “{removing.title}”{removing.dueAt && `, due ${formatDue(removing.dueAt)}`}
          </span>
          <button
            key={removing.id}
            type="button"
            autoFocus={focusUndo}
            onFocus={holdDelete}
            onBlur={scheduleDelete}
            onClick={undoDelete}
            className={smallButton}
          >
            <Icon icon={Undo03Icon} size={16} aria-hidden />
            Undo
          </button>
        </div>
      )}
    </>
  );

  return { present, toggle, requestDelete, setMessage, toasts };
}
