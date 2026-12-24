import type { TaskView } from "./types";

export type TasksUrl = { view?: TaskView; q?: string; task?: string | null };

const VIEWS: TaskView[] = ["today", "upcoming", "overdue", "all", "completed"];

export function viewFrom(params: URLSearchParams): TaskView {
  const view = params.get("view") as TaskView | null;
  return view && VIEWS.includes(view) ? view : "today";
}

function write(params: URLSearchParams, changes: TasksUrl): string {
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value) params.set(name, value);
    else params.delete(name);
  }
  if (params.get("view") === "today") params.delete("view");
  const query = params.toString();
  return query ? `/tasks?${query}` : "/tasks";
}

export function tasksHref(changes: TasksUrl): string {
  return write(new URLSearchParams(), changes);
}

export function updateTasksUrl(changes: TasksUrl, how: "push" | "replace"): void {
  const url = write(new URLSearchParams(window.location.search), changes);
  if (url === window.location.pathname + window.location.search) return;
  if (how === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}
