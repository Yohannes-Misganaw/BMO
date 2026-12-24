"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cachedApi } from "@/lib/cached";
import { formatDue, formatMinutes, isOverdue } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import type { DashboardData, Task, TaskView } from "@/lib/types";
import { FocusSettings } from "./focus-settings";

const generatedFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

function Stat({
  label,
  value,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  tone?: "danger";
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={`text-2xl font-semibold ${tone === "danger" && value > 0 ? "text-rose-700" : "text-slate-900"}`}>
        {value}
      </span>
      <span className="mt-0.5 block text-xs text-slate-600">{label}</span>
    </>
  );
  const className = "rounded-xl border border-slate-200 bg-white px-4 py-3 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${className} hover:border-indigo-300`}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

function useDailyPlan() {
  const { online, pending } = useLocalData();
  const sent = pending === 0;
  const [data, setData] = useState<DashboardData | null>(null);
  const [due, setDue] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);
  const lastPlan = useRef<Promise<void>>(Promise.resolve());

  const plan = useCallback(async () => {
    setGenerating(true);
    try {
      await api("/api/recommendations/daily", { method: "POST" });
      setData((await cachedApi<DashboardData>("/api/dashboard")).data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  }, []);

  const regenerate = useCallback(() => {
    lastPlan.current = lastPlan.current.then(plan);
    return lastPlan.current;
  }, [plan]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data: fresh, savedAt } = await cachedApi<DashboardData>("/api/dashboard");
        if (!active) return;
        setData(fresh);
        setError(null);
        setDue(fresh.recommendationDue && !savedAt);
      } catch (err) {
        if (active) setError((err as Error).message);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [online]);

  useEffect(() => {
    if (!due || !sent || !online || tried.current) return;
    const handle = setTimeout(() => {
      tried.current = true;
      void regenerate();
    }, 0);
    return () => clearTimeout(handle);
  }, [due, sent, online, regenerate]);

  return { data, generating, error, regenerate };
}

export function DashboardOverview({
  counts,
  upcoming,
  anyDueSoon,
  tasks,
  onToggle,
  onSelectView,
}: {
  counts: { pending: number; completedToday: number; overdue: number; upcoming: number };
  upcoming: Task[];
  anyDueSoon: boolean;
  tasks: ReadonlyMap<string, Task>;
  onToggle: (task: Task) => void;
  onSelectView: (view: TaskView) => void;
}) {
  const { online } = useLocalData();
  const { data, generating, error, regenerate } = useDailyPlan();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rec = data?.recommendation ?? null;
  const review = data?.weeklyReview ?? null;
  const items = (rec?.items ?? []).flatMap(({ task, rationale }) => {
    const current = tasks.get(task.id);
    return current ? [{ task: current, rationale }] : [];
  });
  const outdated = rec !== null && items.length === 0 && anyDueSoon;
  const notice = outdated
    ? `Your tasks changed after this plan was made. ${online ? "Refresh to plan them." : "Refresh once you are online."}`
    : rec?.notice;
  const planned = rec ? formatMinutes(rec.plannedMinutes) : null;
  const budget = rec ? formatMinutes(rec.budgetMinutes) : null;

  return (
    <section aria-label="Overview" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Pending" value={counts.pending} onClick={() => onSelectView("all")} />
        <Stat label="Done today" value={counts.completedToday} />
        <Stat label="Overdue" value={counts.overdue} tone="danger" onClick={() => onSelectView("overdue")} />
        <Stat label="Upcoming" value={counts.upcoming} onClick={() => onSelectView("upcoming")} />
      </div>

      {review && !review.readAt && (
        <Link
          href="/insights"
          className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm hover:border-indigo-300"
        >
          <span className="min-w-0">
            <span className="font-semibold text-indigo-900">Your weekly review is ready.</span>{" "}
            <span className="text-indigo-900">{review.summary ?? review.notice}</span>
          </span>
          <span className="shrink-0 font-medium text-indigo-700">Read it</span>
        </Link>
      )}

      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Today’s focus</h2>
              {rec && (
                <p className="text-xs text-slate-600">
                  Planned {generatedFormat.format(new Date(rec.generatedAt))}
                  {items.length > 0 && planned && budget && ` · ${planned} of your ${budget}`}
                  {rec.overBudget && " (over budget)"}
                </p>
              )}
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                aria-expanded={settingsOpen}
                className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
              >
                Settings
              </button>
              <button
                type="button"
                onClick={() => void regenerate()}
                disabled={generating || !online}
                className="rounded-lg px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
              >
                {generating ? "Planning…" : "Refresh"}
              </button>
            </div>
          </div>

          {settingsOpen && (
            <FocusSettings
              onClose={() => setSettingsOpen(false)}
              onSaved={() => {
                setSettingsOpen(false);
                void regenerate();
              }}
            />
          )}

          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          {notice && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{notice}</p>}

          {!rec ? (
            <p className="mt-4 text-sm text-slate-600">{generating ? "Planning your day…" : online ? "No plan yet." : "Your plan needs a connection."}</p>
          ) : (
            items.length > 0 && (
              <ol className="mt-3 space-y-3">
                {items.map(({ task, rationale }, index) => (
                  <li key={task.id} className="flex gap-3">
                    <span className="mt-0.5 w-4 shrink-0 text-right text-xs font-semibold text-slate-600">{index + 1}</span>
                    <input
                      type="checkbox"
                      checked={task.isCompleted}
                      onChange={() => onToggle(task)}
                      aria-label={task.isCompleted ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
                      className="mt-1 size-4 shrink-0 cursor-pointer accent-indigo-600"
                    />
                    <div className="min-w-0">
                      <p
                        className={`break-words text-sm font-medium ${
                          task.isCompleted ? "text-slate-500 line-through" : "text-slate-900"
                        }`}
                      >
                        {task.title}
                      </p>
                      {rationale && <p className="mt-0.5 text-xs text-slate-600">{rationale}</p>}
                      {!rationale && task.dueAt && (
                        <p
                          className={`mt-0.5 text-xs ${
                            isOverdue(task.dueAt, task.isCompleted) ? "text-rose-700" : "text-slate-600"
                          }`}
                        >
                          {isOverdue(task.dueAt, task.isCompleted) ? "Overdue · " : "Due "}
                          {formatDue(task.dueAt)}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Next deadlines</h2>
          {upcoming.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">No upcoming deadlines.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {upcoming.map((task) => (
                <li key={task.id} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-slate-800">{task.title}</span>
                  <span className="shrink-0 text-xs text-slate-600">{formatDue(task.dueAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
