"use client";

import { useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNow, useTaskActions } from "@/components/task-actions";
import { headingClass, Panel, secondaryButton } from "@/components/ui";
import { takeEntry } from "@/lib/entry";
import { formatMinutes } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import { doneSince, type Filters, groupTasks, NO_FILTERS, selectTasks, type TaskGroup, tagsByUse } from "@/lib/local/views";
import { updateTasksUrl, viewFrom } from "@/lib/tasks-url";
import type { Task, TaskView, User } from "@/lib/types";
import { startOfDay } from "@/lib/zoned";
import { AddTask } from "./add-task";
import { QuickAddBar } from "./quick-add-bar";
import { TaskDetails } from "./task-details";
import { TaskFilters } from "./task-filters";
import { rowButtonId, TaskRow } from "./task-row";
import { useTaskEntry } from "./use-task-entry";
import { ViewRail, VIEWS } from "./view-rail";

const PAGE = 100;
const DONE_SHOWN = 3;

function summary(tasks: Task[], view: TaskView): string {
  if (view === "completed") return `${tasks.length} finished`;
  const minutes = tasks.reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);
  const work = formatMinutes(minutes);
  return `${tasks.length} open${work ? `, about ${work} of work` : ""}`;
}

export function TasksBoard({ user }: { user: User }) {
  const { ready, tasks, categories, online, waiting } = useLocalData();
  const { present, toggle, requestDelete, setMessage, toasts } = useTaskActions();
  const entry = useTaskEntry(setMessage);
  const now = useNow();
  const params = useSearchParams();
  const view = viewFrom(params);
  const query = useDeferredValue(params.get("q") ?? "").trim();
  const openId = params.get("task");
  const open = openId ? (present.get(openId) ?? null) : null;
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [limits, setLimits] = useState({ of: "", count: PAGE });
  const [openedHere, setOpenedHere] = useState(false);
  const filtersKey = JSON.stringify(filters);
  const listed = `${view}|${query}|${filtersKey}`;
  const limit = limits.of === listed ? limits.count : PAGE;
  const { timezone } = user;

  const shown = useMemo(
    () => selectTasks(present.values(), { view, search: query, filters, timezone, now }),
    [present, view, query, filters, timezone, now],
  );
  const doneToday = useMemo(() => doneSince(present.values(), startOfDay(now, timezone, 0)), [present, now, timezone]);
  const tags = useMemo(() => tagsByUse(tasks.values()), [tasks]);

  const narrowed = Boolean(query) || filtersKey !== JSON.stringify(NO_FILTERS);
  const ordered = Boolean(query) || filters.sort !== "";
  const groups: TaskGroup[] = ordered
    ? [{ key: "found", label: "", late: false, tasks: shown }].filter((g) => g.tasks.length > 0)
    : groupTasks(shown, { view, timezone, now });
  const showDone = view === "today" && !narrowed && doneToday.length > 0;
  const heading = VIEWS.find((v) => v.id === view)!.label;

  const closedId = useRef<string | null>(null);
  useEffect(() => {
    if (openId || !closedId.current) return;
    (document.getElementById(rowButtonId(closedId.current)) ?? document.getElementById("content"))?.focus();
    closedId.current = null;
  }, [openId]);

  const readEntry = useRef(entry);
  useEffect(() => {
    readEntry.current = entry;
  });
  useEffect(() => {
    if (!ready) return;
    const handle = setTimeout(() => {
      const handed = takeEntry(user.id);
      if (handed?.how === "read") void readEntry.current.read(handed.text);
      else if (handed) readEntry.current.openForm(handed.text);
    }, 0);
    return () => clearTimeout(handle);
  }, [ready, user.id]);

  function openTask(task: Task) {
    setOpenedHere(true);
    updateTasksUrl({ task: task.id }, "push");
  }

  function closeTask() {
    closedId.current = openId;
    updateTasksUrl({ task: null }, "push");
  }

  function deleteTask(task: Task, byKeyboard: boolean) {
    requestDelete(task, byKeyboard);
    updateTasksUrl({ task: null }, "replace");
  }

  function choose(next: TaskView) {
    entry.cancel();
    updateTasksUrl({ view: next, task: null }, "push");
  }

  const row = (task: Task, timeOnly: boolean) => (
    <TaskRow
      key={task.id}
      task={task}
      timeOnly={timeOnly}
      selected={task.id === open?.id}
      waiting={waiting.has(task.id)}
      onToggle={toggle}
      onOpen={openTask}
    />
  );

  function groupList() {
    let left = limit;
    return groups.map((group) => {
      const part = group.tasks.slice(0, Math.max(0, left));
      left -= part.length;
      if (!part.length) return null;
      return (
        <div key={group.key}>
          {group.label && (
            <h2 className={`mb-2.5 px-1 text-sm font-semibold ${group.late ? "text-red-deep" : ""}`}>
              {group.label} <span className={`ml-1 font-mono font-normal ${group.late ? "" : "text-ink-2"}`}>{group.tasks.length}</span>
            </h2>
          )}
          <ul className="space-y-2.5">{part.map((task) => row(task, group.key === "today"))}</ul>
        </div>
      );
    });
  }

  if (!ready) {
    return (
      <p role="status" className="py-16 text-center text-ink-2">
        {online ? "Loading your tasks…" : "Connect to the internet once to load your tasks onto this device."}
      </p>
    );
  }

  const layout = entry.editor
    ? "lg:grid-cols-[5.25rem_minmax(0,1fr)]"
    : open
      ? "lg:grid-cols-[5.25rem_minmax(0,1fr)_minmax(0,24rem)] xl:grid-cols-[5.25rem_minmax(0,1fr)_minmax(0,27.5rem)]"
      : "lg:grid-cols-[5.25rem_minmax(0,1fr)]";

  return (
    <div className={`grid min-w-0 items-start gap-5 ${layout}`}>
      <ViewRail view={view} onChange={choose} />
      {entry.editor ? (
        <div className="min-w-0">
          <h1 className="sr-only">Add a task</h1>
          <AddTask key={entry.editor.key} entry={entry} editor={entry.editor} knownTags={tags} now={now} />
        </div>
      ) : (
        <>
          <div className={`min-w-0 flex-col gap-4 ${open ? "hidden lg:flex" : "flex"}`}>
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1">
              <h1 className={headingClass}>{heading}</h1>
              <p role="status" className="text-ink-2">
                {query ? `${shown.length} ${shown.length === 1 ? "match" : "matches"} for “${query}”` : summary(shown, view)}
              </p>
            </div>
            <QuickAddBar entry={entry} />
            <TaskFilters filters={filters} categories={categories} tags={tags} onChange={setFilters} />
            <Panel aria-label={`${heading} tasks`}>
              {shown.length === 0 && (
                <p className="py-8 text-center text-ink-2">
                  {narrowed ? "No tasks match. Try other words or clear the filters." : "Nothing here. Add a task above."}
                </p>
              )}
              {groupList()}
              {shown.length > limit && (
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => setLimits({ of: listed, count: limit + PAGE })} className={secondaryButton}>
                    Show more
                  </button>
                  <p role="status" className="text-sm text-ink-2">
                    Showing {limit} of {shown.length}
                  </p>
                </div>
              )}
              {showDone && (
                <div>
                  <div className="mb-2.5 flex items-center justify-between gap-3 px-1 text-sm">
                    <h2 className="font-semibold">
                      Done today <span className="ml-1 font-mono font-normal text-ink-2">{doneToday.length}</span>
                    </h2>
                    {doneToday.length > DONE_SHOWN && (
                      <button type="button" className="font-semibold text-ink-2 hover:text-ink" onClick={() => choose("completed")}>
                        Show all {doneToday.length}
                      </button>
                    )}
                  </div>
                  <ul className="space-y-2.5">{doneToday.slice(0, DONE_SHOWN).map((task) => row(task, true))}</ul>
                </div>
              )}
            </Panel>
          </div>
          {open && (
            <div className="min-w-0 lg:sticky lg:top-6">
              <TaskDetails
                key={open.id}
                task={open}
                now={now}
                knownTags={tags}
                takeFocus={openedHere}
                onToggle={toggle}
                onDelete={deleteTask}
                onMessage={setMessage}
                onClose={closeTask}
              />
            </div>
          )}
        </>
      )}
      {toasts}
    </div>
  );
}
