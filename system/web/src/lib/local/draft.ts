import { newId } from "../ids";
import type { Recurrence, Task } from "../types";
import type { Edit, TaskFields } from "./changes";

export type TaskDraft = {
  title: string;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  categoryId: string;
  tags: string[];
  description: string | null;
  recurrence: Recurrence | null;
  priorityScore: number | null;
  subtasks: string[];
};

export const AUTO_CATEGORY = "auto";

export function blankDraft(title: string): TaskDraft {
  return {
    title,
    dueAt: null,
    estimatedMinutes: null,
    importance: 3,
    categoryId: AUTO_CATEGORY,
    tags: [],
    description: null,
    recurrence: null,
    priorityScore: null,
    subtasks: [],
  };
}

export function draftOf(task: Task): TaskDraft {
  const { title, dueAt, estimatedMinutes, importance, categoryId, tags, description, recurrence } = task;
  return {
    title,
    dueAt,
    estimatedMinutes,
    importance,
    categoryId,
    tags,
    description,
    recurrence,
    priorityScore: task.priorityOverridden ? task.priorityScore : null,
    subtasks: task.subtasks.map((s) => s.title),
  };
}

export function newTaskEdits(draft: TaskDraft): Edit[] {
  const { subtasks, categoryId, priorityScore, ...fields } = draft;
  const taskId = newId();
  const automatic = categoryId === AUTO_CATEGORY;
  const create: Edit = {
    type: "task.create",
    taskId,
    fields: { ...fields, ...(!automatic && { categoryId }), ...(priorityScore !== null && { priorityScore }) },
    steps: subtasks.map((title) => ({ id: newId(), title })),
  };
  return automatic ? [create, { type: "task.evaluate", taskId, scope: "category" }] : [create];
}

const comparable = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);
const same = (a: unknown, b: unknown) => comparable(a) === comparable(b);

export function changedFields(before: TaskDraft, after: TaskDraft): Partial<TaskFields> {
  const names = Object.keys(after).filter((name) => name !== "subtasks") as Exclude<keyof TaskDraft, "subtasks">[];
  return Object.fromEntries(
    names.filter((name) => !same(before[name], after[name])).map((name) => [name, after[name]]),
  ) as Partial<TaskFields>;
}
