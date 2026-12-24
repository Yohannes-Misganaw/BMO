"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { DashboardOverview } from "@/components/dashboard-overview";
import { QuickAdd } from "@/components/quick-add";
import { SignedInPage } from "@/components/signed-in-page";
import { TaskFilters } from "@/components/task-filters";
import { TaskItem } from "@/components/task-item";
import { secondaryButton } from "@/components/ui";
import { formatDue } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import { countTasks, type Filters, isAnyDueWithinWeek, nextDeadlines, NO_FILTERS, selectTasks, tagsByUse } from "@/lib/local/views";
import type { Task, TaskView, User } from "@/lib/types";

const VIEWS: { id: TaskView; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "overdue", label: "Overdue" },
  { id: "all", label: "All open" },
  { id: "completed", label: "Completed" },
];

const UNDO_MS = 6000;
const PAGE = 100;
const MINUTE_MS = 60_000;
const toast = "fixed inset-x-0 bottom-6 mx-auto w-fit max-w-[90vw] rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg";

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(handle);
  }, []);
  return now;
}

function Tasks({ user }: { user: User }) {
  const { ready, tasks, categories, online, edit } = useLocalData();
  const now = useNow();
  const [view, setView] = useState<TaskView>("today");
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);
  const [focusUndo, setFocusUndo] = useState(false);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<Task | null>(null);

  const present = useMemo(() => {
    if (!removing) return tasks;
    return new Map([...tasks].filter(([id]) => id !== removing.id));
  }, [tasks, removing]);
  const shown = useMemo(
    () => selectTasks(present.values(), { view, search: query, filters, timezone: user.timezone, now }),
    [present, view, query, filters, user.timezone, now],
  );
  const counts = useMemo(() => countTasks(present.values(), user.timezone, now), [present, user.timezone, now]);
  const upcoming = useMemo(() => nextDeadlines(present.values(), now, 5), [present, now]);
  const anyDueSoon = useMemo(() => isAnyDueWithinWeek(present.values(), now), [present, now]);
  const tags = useMemo(() => tagsByUse(tasks.values()), [tasks]);
  const activeFilters = [filters.categoryId, filters.tag, filters.priority, filters.dueFrom, filters.dueTo].filter(Boolean).length;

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
    const handle = setTimeout(() => setMessage(null), 5000);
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
    if (isCompleted) {
      setMessage(task.recurrence ? `Done. “${task.title}” will come back on its next date.` : `Done: “${task.title}”`);
    }
  }

  function choose(next: TaskView) {
    setView(next);
    setLimit(PAGE);
  }

  if (!ready) {
    return (
      <p role="status" className="py-16 text-center text-sm text-slate-600">
        {online ? "Loading your tasks…" : "Connect to the internet once to load your tasks onto this device."}
      </p>
    );
  }

  const empty = query.trim() || activeFilters ? "No tasks match. Try other words or clear the filters." : "Nothing here. Add a task above.";

  return (
    <>
      <div className="mb-10">
        <DashboardOverview counts={counts} upcoming={upcoming} anyDueSoon={anyDueSoon} tasks={present} onToggle={toggle} onSelectView={choose} />
      </div>

      <h1 className="text-2xl font-semibold text-slate-900">What needs doing?</h1>
      <p className="mt-1 text-sm text-slate-600">Describe a task in your own words. TaPS works out the details.</p>
      <div className="mt-6">
        <QuickAdd knownTags={tags} onSaved={setMessage} />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Task views" className="flex flex-wrap gap-1 rounded-xl bg-slate-200/60 p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => choose(v.id)}
              aria-pressed={view === v.id}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                view === v.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {v.label}
            </button>
          ))}
        </nav>
        <div className="flex w-full gap-2 sm:w-auto">
          <label className="min-w-0 flex-1 sm:w-56">
            <span className="sr-only">Search tasks</span>
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(PAGE);
              }}
              placeholder="Search"
              className="w-full rounded-lg border border-slate-500 bg-white px-3 py-1.5 text-sm placeholder:text-slate-500"
            />
          </label>
          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((v) => !v)}
            className={secondaryButton}
          >
            {activeFilters ? `Filters (${activeFilters})` : "Filters"}
          </button>
        </div>
      </div>
      {filtersOpen && (
        <TaskFilters
          filters={filters}
          categories={categories}
          tags={tags}
          onChange={(next) => {
            setFilters(next);
            setLimit(PAGE);
          }}
        />
      )}

      <section aria-label="Tasks" className="mt-4 overflow-visible rounded-xl border border-slate-200 bg-white">
        {shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-slate-600">{empty}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.slice(0, limit).map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                knownTags={tags}
                onToggle={toggle}
                onDelete={requestDelete}
                onMessage={setMessage}
              />
            ))}
          </ul>
        )}
      </section>
      <p role="status" className="mt-2 text-xs text-slate-600">
        {shown.length > limit ? `Showing ${limit} of ${shown.length} tasks.` : `${shown.length} ${shown.length === 1 ? "task" : "tasks"}`}
      </p>
      {shown.length > limit && (
        <button type="button" onClick={() => setLimit((n) => n + PAGE)} className={`${secondaryButton} mt-2`}>
          Show more
        </button>
      )}

      {message && !removing && (
        <div role="status" className={`${toast} truncate`}>
          {message}
        </div>
      )}
      {removing && (
        <div role="status" className={`${toast} flex items-center gap-4`}>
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
            className="font-semibold text-indigo-300 hover:text-indigo-200"
          >
            Undo
          </button>
        </div>
      )}
    </>
  );
}

export default function Dashboard() {
  return <SignedInPage>{(user) => <Tasks key={user.id} user={user} />}</SignedInPage>;
}
