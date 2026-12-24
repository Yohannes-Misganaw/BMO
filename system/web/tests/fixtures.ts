import type { Category, Task, User } from "@/lib/types";

export const CATEGORIES: Category[] = [
  { id: "c-academic", name: "Academic", isDefault: true, taskCount: 0 },
  { id: "c-personal", name: "Personal", isDefault: true, taskCount: 0 },
];

export const USER: User = {
  id: "user-1",
  username: "sam",
  email: "sam@example.com",
  displayName: null,
  timezone: "Africa/Addis_Ababa",
  role: "user",
  workStart: null,
  workEnd: null,
  avatarUpdatedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

export function makeTask(change: Partial<Task> & { id: string }): Task {
  return {
    title: change.id,
    description: null,
    dueAt: null,
    estimatedMinutes: null,
    importance: 3,
    priorityScore: 50,
    priorityOverridden: false,
    categoryId: "c-personal",
    categoryName: CATEGORIES.find((c) => c.id === (change.categoryId ?? "c-personal"))!.name,
    categoryOverridden: false,
    isCompleted: false,
    completedAt: null,
    tags: [],
    recurrence: null,
    seriesId: null,
    occurrenceIndex: 0,
    subtasks: [],
    aiPending: false,
    fieldTimes: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...change,
  };
}
