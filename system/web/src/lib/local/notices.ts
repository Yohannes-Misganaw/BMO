import { formatDue, formatMinutes, IMPORTANCE_LABELS, priorityLevel, recurrenceLabel } from "../format";
import type { Category, Recurrence } from "../types";
import type { Change } from "./changes";

export type Overwritten = { field: string; winner: "this-device" | "other-device"; kept: unknown; lost: unknown };

export type ChangeResult = {
  id: string;
  status: "applied" | "kept" | "gone" | "rejected";
  title?: string;
  overwritten?: Overwritten[];
  message?: string;
};

export type Notice = { id: string; at: string; text: string };

const FIELD_NAMES: Record<string, string> = {
  title: "title",
  description: "description",
  dueAt: "due date",
  estimatedMinutes: "estimate",
  importance: "importance",
  categoryId: "category",
  tags: "tags",
  recurrence: "repetition",
  priorityScore: "priority",
  isCompleted: "status",
  step: "step",
};

function shorten(text: string): string {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

function describe(field: string, value: unknown, categories: Category[]): string {
  const quoted = (text: string) => `“${shorten(text)}”`;
  switch (field) {
    case "dueAt":
      return formatDue(value as string | null) ?? "no due date";
    case "estimatedMinutes":
      return formatMinutes(value as number | null) ?? "no estimate";
    case "importance":
      return IMPORTANCE_LABELS[(value as number) - 1] ?? String(value);
    case "categoryId":
      return categories.find((c) => c.id === value)?.name ?? "a deleted category";
    case "tags":
      return (value as string[]).length ? (value as string[]).map((t) => `#${t}`).join(" ") : "no tags";
    case "recurrence":
      return recurrenceLabel(value as Recurrence | null) ?? "no repetition";
    case "priorityScore":
      return value === null ? "automatic" : priorityLevel(value as number).label;
    case "isCompleted":
      return value ? "done" : "not done";
    case "step": {
      const step = value as { title: string; isCompleted: boolean };
      return `${quoted(step.title)} (${step.isCompleted ? "done" : "not done"})`;
    }
    default:
      return value ? quoted(String(value)) : "nothing";
  }
}

export function noticesFor(change: Change, result: ChangeResult, categories: Category[], at: string): Notice[] {
  const name = `“${shorten(result.title ?? change.label)}”`;
  const note = (key: string, text: string): Notice => ({ id: `${change.id}:${key}`, at, text });
  if (result.status === "rejected") return [note("rejected", `A change to ${name} was not saved. ${result.message}.`)];
  if (result.status === "kept") {
    return [note("kept", `${name} was not deleted, because it was edited on another device after you deleted it here.`)];
  }
  if (result.status === "gone") {
    return [
      note(
        "gone",
        result.message
          ? `Your change to a step of ${name} was not saved. ${result.message}.`
          : `${name} was deleted on another device, so your change to it was not saved.`,
      ),
    ];
  }
  return (result.overwritten ?? []).map((o) => {
    if (o.field === "stepOrder") {
      return note(o.field, `The steps of ${name} were put in another order on another device later, so that order was kept.`);
    }
    const field = FIELD_NAMES[o.field] ?? o.field;
    const kept = describe(o.field, o.kept, categories);
    const lost = describe(o.field, o.lost, categories);
    return note(
      o.field,
      o.winner === "other-device"
        ? `${name}: the ${field} is now ${kept}, set on another device. Your ${lost} was replaced.`
        : `${name}: your ${field} ${kept} replaced ${lost}, which was set on another device earlier.`,
    );
  });
}
