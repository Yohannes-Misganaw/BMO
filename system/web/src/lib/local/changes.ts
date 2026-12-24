import type { Category, Recurrence, Subtask, Task } from "../types";

export type TaskFields = {
  title: string;
  description: string | null;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  categoryId: string;
  tags: string[];
  recurrence: Recurrence | null;
  priorityScore: number | null;
  isCompleted: boolean;
};

export type NewStep = { id: string; title: string };
type NewTaskFields = Partial<Omit<TaskFields, "isCompleted" | "priorityScore">> & { title: string; priorityScore?: number };

export type Edit = { taskId: string } & (
  | { type: "task.create"; fields: NewTaskFields; steps: NewStep[]; interpret?: string }
  | { type: "task.update"; fields: Partial<TaskFields>; fromEvaluation?: boolean; seen?: Record<string, string> }
  | { type: "task.evaluate"; scope: "all" | "category" }
  | { type: "task.delete" }
  | { type: "step.add"; stepId: string; title: string }
  | { type: "step.update"; stepId: string; fields: { title?: string; isCompleted?: boolean } }
  | { type: "step.delete"; stepId: string }
  | { type: "steps.order"; ids: string[] }
);

export type Change = Edit & { id: string; at: string; order: number; label: string; seen?: Record<string, string> };

const HOUR_MS = 3_600_000;

export function deadlinePriority(dueAt: string | null, now: number): number {
  if (!dueAt) return 20;
  const hoursLeft = (new Date(dueAt).getTime() - now) / HOUR_MS;
  if (hoursLeft <= 0) return 100;
  return Math.round(Math.max(100 * Math.exp(-hoursLeft / 72), 20) * 100) / 100;
}

function withSteps(task: Task, steps: Subtask[]): Task {
  return { ...task, subtasks: steps };
}

function created(change: Extract<Change, { type: "task.create" }>, categories: Category[]): Task {
  const { fields } = change;
  const category =
    categories.find((c) => c.id === fields.categoryId) ?? categories.find((c) => c.name === "Personal") ?? categories[0];
  const dueAt = fields.dueAt ?? null;
  return {
    id: change.taskId,
    title: fields.title,
    description: fields.description ?? null,
    dueAt,
    estimatedMinutes: fields.estimatedMinutes ?? null,
    importance: fields.importance ?? 3,
    priorityScore: fields.priorityScore ?? deadlinePriority(dueAt, new Date(change.at).getTime()),
    priorityOverridden: fields.priorityScore !== undefined,
    categoryId: category?.id ?? "",
    categoryName: category?.name ?? "",
    categoryOverridden: false,
    isCompleted: false,
    completedAt: null,
    tags: fields.tags ?? [],
    recurrence: fields.recurrence ?? null,
    seriesId: null,
    occurrenceIndex: 0,
    subtasks: change.steps.map((s, i) => ({ ...s, isCompleted: false, completedAt: null, sortOrder: i })),
    aiPending: change.interpret !== undefined,
    fieldTimes: {},
    createdAt: change.at,
    updatedAt: change.at,
  };
}

function updated(task: Task, change: Extract<Change, { type: "task.update" }>, categories: Category[]): Task {
  const { priorityScore, isCompleted, categoryId, ...plain } = change.fields;
  const next: Task = { ...task, ...plain, updatedAt: change.at };
  if (categoryId !== undefined) {
    next.categoryId = categoryId;
    next.categoryName = categories.find((c) => c.id === categoryId)?.name ?? task.categoryName;
  }
  if (isCompleted !== undefined && isCompleted !== task.isCompleted) {
    next.isCompleted = isCompleted;
    next.completedAt = isCompleted ? change.at : null;
  }
  if (typeof priorityScore === "number") {
    next.priorityScore = priorityScore;
    next.priorityOverridden = true;
  } else if (priorityScore === null || change.fromEvaluation) {
    next.priorityOverridden = false;
  }
  const dueMoved = plain.dueAt !== undefined && plain.dueAt !== task.dueAt;
  if (!next.priorityOverridden && (dueMoved || task.priorityOverridden)) {
    next.priorityScore = deadlinePriority(next.dueAt, new Date(change.at).getTime());
  }
  return next;
}

function changedSteps(task: Task, change: Change): Subtask[] {
  switch (change.type) {
    case "step.add":
      if (task.subtasks.some((s) => s.id === change.stepId)) return task.subtasks;
      return [
        ...task.subtasks,
        { id: change.stepId, title: change.title, isCompleted: false, completedAt: null, sortOrder: task.subtasks.length },
      ];
    case "step.update":
      return task.subtasks.map((s) =>
        s.id === change.stepId
          ? { ...s, ...change.fields, completedAt: (change.fields.isCompleted ?? s.isCompleted) ? (s.completedAt ?? change.at) : null }
          : s,
      );
    case "step.delete":
      return task.subtasks.filter((s) => s.id !== change.stepId);
    case "steps.order": {
      const position = new Map(change.ids.map((id, index) => [id, index]));
      const rank = (s: Subtask) => position.get(s.id) ?? change.ids.length + s.sortOrder;
      return [...task.subtasks].sort((a, b) => rank(a) - rank(b)).map((s, index) => ({ ...s, sortOrder: index }));
    }
    default:
      return task.subtasks;
  }
}

export function applyChange(tasks: Map<string, Task>, change: Change, categories: Category[]): void {
  const task = tasks.get(change.taskId);
  if (change.type === "task.create") {
    if (!task) tasks.set(change.taskId, created(change, categories));
    return;
  }
  if (!task) return;
  if (change.type === "task.delete") tasks.delete(change.taskId);
  else if (change.type === "task.update") tasks.set(task.id, updated(task, change, categories));
  else if (change.type === "task.evaluate") tasks.set(task.id, { ...task, aiPending: true });
  else tasks.set(task.id, withSteps(task, changedSteps(task, change)));
}

export function project(server: ReadonlyMap<string, Task>, queue: Change[], categories: Category[]): Map<string, Task> {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const tasks = new Map<string, Task>();
  for (const [id, task] of server) {
    const categoryName = names.get(task.categoryId) ?? task.categoryName;
    tasks.set(id, categoryName === task.categoryName ? task : { ...task, categoryName });
  }
  for (const change of queue) applyChange(tasks, change, categories);
  return tasks;
}
