import type { FieldTimes, TaskDto, UpdateTaskInput } from "../tasks/service.js";

export const AI_WRITER = "ai";

export const EDITABLE_FIELDS = [
  "title",
  "description",
  "dueAt",
  "estimatedMinutes",
  "importance",
  "categoryId",
  "tags",
  "recurrence",
  "priorityScore",
  "isCompleted",
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

export type Overwritten = {
  field: EditableField | "step" | "stepOrder";
  winner: "this-device" | "other-device";
  kept: unknown;
  lost: unknown;
};

export type Edit = { clientId: string; at: Date; seen: Record<string, string> };

type Verdict = "wins" | "wins-over-unseen" | "loses";

export function judge(stored: FieldTimes[string] | undefined, field: string, edit: Edit): Verdict {
  if (!stored || stored.by === edit.clientId || stored.by === AI_WRITER || edit.seen[field] === stored.at) return "wins";
  return edit.at > new Date(stored.at) ? "wins-over-unseen" : "loses";
}

export function editedLater(times: FieldTimes, edit: Edit): boolean {
  return Object.entries(times).some(([field, time]) => judge(time, field, edit) === "loses");
}

export function stampAfter(stored: FieldTimes[string] | undefined, edit: Edit): FieldTimes[string] {
  const at = Math.max(edit.at.getTime(), stored ? new Date(stored.at).getTime() + 1 : 0);
  return { at: new Date(at).toISOString(), by: edit.clientId };
}

export function currentValue(task: TaskDto, field: EditableField): unknown {
  return field === "priorityScore" && !task.priorityOverridden ? null : task[field];
}

function comparable(field: EditableField, value: unknown): string {
  if (field === "tags") return JSON.stringify((value as string[]).map((t) => t.replace(/^#/, "").toLowerCase()).sort());
  if (field === "description") return JSON.stringify(value || null);
  if (field === "recurrence" && value) {
    const { unit, interval } = value as { unit: string; interval: number };
    return `${unit}:${interval}`;
  }
  return JSON.stringify(value ?? null);
}

export function mergeFields(
  task: TaskDto,
  times: FieldTimes,
  fields: UpdateTaskInput,
  edit: Edit,
): { accepted: UpdateTaskInput; stamps: FieldTimes; overwritten: Overwritten[] } {
  const accepted: Record<string, unknown> = {};
  const stamps: FieldTimes = {};
  const overwritten: Overwritten[] = [];
  for (const field of EDITABLE_FIELDS) {
    const mine: unknown = fields[field];
    if (mine === undefined) continue;
    const theirs = currentValue(task, field);
    const differs = comparable(field, mine) !== comparable(field, theirs);
    const verdict = judge(times[field], field, edit);
    if (verdict === "loses") {
      if (differs) overwritten.push({ field, winner: "other-device", kept: theirs, lost: mine });
      continue;
    }
    if (verdict === "wins-over-unseen" && differs) {
      overwritten.push({ field, winner: "this-device", kept: mine, lost: theirs });
    }
    accepted[field] = mine;
    stamps[field] = stampAfter(times[field], edit);
  }
  return { accepted: accepted as UpdateTaskInput, stamps, overwritten };
}
