"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardOverview } from "@/components/dashboard-overview";
import { QuickAdd } from "@/components/quick-add";
import { type SubtaskActions, TaskItem } from "@/components/task-item";
import { api } from "@/lib/api";
import { formatDue } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import type { Category, DailyRecommendation, DashboardData, Subtask, Task, TaskView } from "@/lib/types";

const VIEWS: { id: TaskView; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "overdue", label: "Overdue" },
  { id: "all", label: "All open" },
  { id: "completed", label: "Completed" },
];

const UNDO_MS = 5000;

function queryFor(view: TaskView, search: string): string {
  const params = new URLSearchParams();
  if (view === "today" || view === "upcoming" || view === "overdue") params.set("view", view);
  if (view === "all") params.set("completed", "false");
  if (view === "completed") {
    params.set("completed", "true");
    params.set("sort", "created");
    params.set("order", "desc");
  }
  if (search.trim()) params.set("q", search.trim());
  return params.toString();
}

export default function Dashboard() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [view, setView] = useState<TaskView>("today");
  const [search, setSearch] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const deleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestId = useRef(0);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [generating, setGenerating] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const autoPlanTried = useRef(false);
  const dashboardRequestId = useRef(0);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const loadTasks = useCallback(async () => {
    const id = ++requestId.current;
    setFetching(true);
    try {
      const res = await api<{ tasks: Task[] }>(`/api/tasks?${queryFor(view, search)}`);
      if (id === requestId.current) {
        setTasks(res.tasks);
        setError(null);
      }
    } catch (err) {
      if (id === requestId.current) setError((err as Error).message);
    } finally {
      if (id === requestId.current) setFetching(false);
    }
  }, [view, search]);

  const generatePlan = useCallback(async () => {
    setGenerating(true);
    try {
      const res = await api<{ recommendation: DailyRecommendation }>("/api/recommendations/daily", { method: "POST" });
      dashboardRequestId.current += 1;
      setDashboard((d) => (d ? { ...d, recommendation: res.recommendation, recommendationDue: false } : d));
      setDashboardError(null);
      autoPlanTried.current = false;
    } catch (err) {
      setDashboardError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    const id = ++dashboardRequestId.current;
    try {
      const res = await api<DashboardData>("/api/dashboard");
      if (id !== dashboardRequestId.current) return;
      setDashboard(res);
      setDashboardError(null);
      if (res.recommendationDue && !autoPlanTried.current) {
        autoPlanTried.current = true;
        await generatePlan();
      }
    } catch (err) {
      if (id === dashboardRequestId.current) setDashboardError((err as Error).message);
    }
  }, [generatePlan]);

  const refreshAll = useCallback(() => {
    void loadTasks();
    void loadDashboard();
  }, [loadTasks, loadDashboard]);

  useEffect(() => {
    if (!user) return;
    const handle = setTimeout(() => void loadDashboard(), 0);
    return () => clearTimeout(handle);
  }, [user, loadDashboard]);

  useEffect(() => {
    if (!user) return;
    api<{ categories: Category[] }>("/api/categories")
      .then((res) => setCategories(res.categories))
      .catch((err: Error) => setError(err.message));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const handle = setTimeout(loadTasks, search ? 250 : 0);
    return () => clearTimeout(handle);
  }, [user, loadTasks, search]);

  const commitDelete = useCallback(async (task: Task) => {
    try {
      await api(`/api/tasks/${task.id}`, { method: "DELETE" });
      void loadDashboard();
    } catch (err) {
      setError((err as Error).message);
    }
  }, [loadDashboard]);

  useEffect(() => () => {
    if (deleteTimer.current) clearTimeout(deleteTimer.current);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const handle = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(handle);
  }, [notice]);

  const replaceTask = (updated: Task) => setTasks((list) => list.map((t) => (t.id === updated.id ? updated : t)));

  async function stepRequest(task: Task, path: string, method: string, body?: unknown): Promise<boolean> {
    try {
      const res = await api<{ task: Task }>(`/api/tasks/${task.id}/subtasks${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      replaceTask(res.task);
      setError(null);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  }

  const steps: SubtaskActions = {
    add: (task, title) => stepRequest(task, "", "POST", { title }),
    toggle: (task, step: Subtask) => stepRequest(task, `/${step.id}`, "PATCH", { isCompleted: !step.isCompleted }),
    remove: (task, step: Subtask) => stepRequest(task, `/${step.id}`, "DELETE"),
    moveUp: (task, step: Subtask) => {
      const ids = task.subtasks.map((s) => s.id);
      const index = ids.indexOf(step.id);
      if (index <= 0) return Promise.resolve(false);
      [ids[index - 1], ids[index]] = [ids[index]!, ids[index - 1]!];
      return stepRequest(task, "/order", "PUT", { ids });
    },
  };

  function requestDelete(task: Task) {
    if (deleteTimer.current && pendingDelete) {
      clearTimeout(deleteTimer.current);
      void commitDelete(pendingDelete);
    }
    setTasks((list) => list.filter((t) => t.id !== task.id));
    setPendingDelete(task);
    deleteTimer.current = setTimeout(() => {
      deleteTimer.current = null;
      setPendingDelete(null);
      void commitDelete(task);
    }, UNDO_MS);
  }

  function undoDelete() {
    if (deleteTimer.current) clearTimeout(deleteTimer.current);
    deleteTimer.current = null;
    setPendingDelete(null);
    refreshAll();
  }

  async function toggle(task: Task) {
    setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, isCompleted: !t.isCompleted } : t)));
    setDashboard((d) =>
      d?.recommendation
        ? {
            ...d,
            recommendation: {
              ...d.recommendation,
              items: d.recommendation.items.map((item) =>
                item.task.id === task.id ? { ...item, task: { ...item.task, isCompleted: !task.isCompleted } } : item,
              ),
            },
          }
        : d,
    );
    try {
      const res = await api<{ task: Task; nextOccurrence: Task | null }>(`/api/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isCompleted: !task.isCompleted }),
      });
      if (res.nextOccurrence) setNotice(`Next “${res.nextOccurrence.title}”: ${formatDue(res.nextOccurrence.dueAt)}`);
    } catch (err) {
      setError((err as Error).message);
    }
    refreshAll();
  }

  if (loading || !user) {
    return <main className="flex flex-1 items-center justify-center text-sm text-slate-500">Loading…</main>;
  }

  return (
    <div className="flex flex-1 flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <span className="text-sm font-semibold tracking-wide text-indigo-600">TaPS</span>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-600">{user.displayName ?? user.username}</span>
            <button
              type="button"
              onClick={() => void logout().then(() => router.replace("/login"))}
              className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
        {!dashboard && dashboardError && (
          <p role="alert" className="mb-6 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {dashboardError}
          </p>
        )}
        {dashboard && (
          <div className="mb-10">
            <DashboardOverview
              data={dashboard}
              generating={generating}
              error={dashboardError}
              onRegenerate={() => void generatePlan()}
              onToggle={toggle}
              onSelectView={setView}
              onPreferencesSaved={() => void generatePlan()}
            />
          </div>
        )}

        <h1 className="text-2xl font-semibold text-slate-900">What needs doing?</h1>
        <p className="mt-1 text-sm text-slate-500">Describe a task in your own words. TaPS works out the details.</p>

        <div className="mt-6">
          <QuickAdd categories={categories} onCreated={refreshAll} />
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Task views" className="flex gap-1 rounded-xl bg-slate-200/60 p-1">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                aria-pressed={view === v.id}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  view === v.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {v.label}
              </button>
            ))}
          </nav>
          <label className="w-full sm:w-56">
            <span className="sr-only">Search tasks</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </label>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        )}

        <section className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white" aria-busy={fetching}>
          {tasks.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-500">
              {fetching ? "Loading tasks…" : search ? "No tasks match your search." : "Nothing here. Enjoy the calm."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {tasks.map((task) => (
                <TaskItem key={task.id} task={task} onToggle={toggle} onDelete={requestDelete} steps={steps} />
              ))}
            </ul>
          )}
        </section>
      </main>

      {notice && !pendingDelete && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-6 mx-auto w-fit max-w-[90vw] truncate rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
        >
          {notice}
        </div>
      )}

      {pendingDelete && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-6 mx-auto flex w-fit max-w-[90vw] items-center gap-4 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
        >
          <span className="truncate">Deleted “{pendingDelete.title}”</span>
          <button type="button" onClick={undoDelete} className="font-semibold text-indigo-300 hover:text-indigo-200">
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
