import { describe, expect, it } from "vitest";
import { type Change, project } from "@/lib/local/changes";
import { countTasks, type Filters, isAnyDueWithinWeek, NO_FILTERS, selectTasks, tagsByUse } from "@/lib/local/views";
import type { Task, TaskView } from "@/lib/types";
import { startOfDay } from "@/lib/zoned";
import { CATEGORIES, makeTask } from "./fixtures";

const iso = (at: number) => new Date(at).toISOString();

describe("days in the user's time zone", () => {
  it("starts at local midnight, also around clock changes", () => {
    const cases: [string, string, number, string][] = [
      ["2026-12-24T22:30:00Z", "Africa/Addis_Ababa", 0, "2026-12-24T21:00:00.000Z"],
      ["2026-12-24T20:30:00Z", "Africa/Addis_Ababa", 1, "2026-12-24T21:00:00.000Z"],
      ["2026-03-07T15:00:00Z", "America/New_York", 1, "2026-03-08T05:00:00.000Z"],
      ["2026-03-07T15:00:00Z", "America/New_York", 2, "2026-03-09T04:00:00.000Z"],
      ["2026-10-31T15:00:00Z", "America/New_York", 2, "2026-11-02T05:00:00.000Z"],
      ["2026-10-03T15:00:00Z", "Australia/Sydney", 0, "2026-10-03T14:00:00.000Z"],
      ["2026-09-05T15:00:00Z", "America/Santiago", 1, "2026-09-06T04:00:00.000Z"],
      ["2026-06-10T00:00:00Z", "Pacific/Kiritimati", 0, "2026-06-09T10:00:00.000Z"],
    ];
    for (const [now, zone, ahead, expected] of cases) {
      expect(iso(startOfDay(Date.parse(now), zone, ahead)), `${now} ${zone} +${ahead}`).toBe(expected);
    }
  });
});

describe("choosing tasks", () => {
  const now = Date.parse("2026-12-24T09:00:00Z");
  const hours = (n: number) => iso(now + n * 3_600_000);

  it("knows whether anything open is due within a week", () => {
    const due = (dueAt: string | null, isCompleted = false) => isAnyDueWithinWeek([makeTask({ id: "t", dueAt, isCompleted })], now);
    expect([due(hours(-5)), due(hours(167)), due(hours(169)), due(null), due(hours(5), true)]).toEqual([true, true, false, false, false]);
  });

  const tasks: Task[] = [
    makeTask({ id: "late", dueAt: hours(-5), priorityScore: 90, tags: ["Exam"] }),
    makeTask({ id: "tonight", dueAt: hours(11), priorityScore: 60 }),
    makeTask({ id: "midnight", dueAt: hours(12), priorityScore: 30, description: "Calculator needed" }),
    makeTask({ id: "far", dueAt: hours(24 * 9), priorityScore: 10, categoryId: "c-academic" }),
    makeTask({ id: "someday", title: "Buy exam pens", priorityScore: 20 }),
    makeTask({ id: "older", isCompleted: true, completedAt: hours(-30) }),
    makeTask({ id: "newer", isCompleted: true, completedAt: hours(-2) }),
  ];
  const pick = (view: TaskView, filters: Partial<Filters> = {}, search = "") =>
    selectTasks(tasks, { view, search, filters: { ...NO_FILTERS, ...filters }, timezone: "Africa/Addis_Ababa", now }).map(
      (t) => t.id,
    );

  it("splits them into views", () => {
    expect(pick("today")).toEqual(["late", "tonight"]);
    expect(pick("upcoming")).toEqual(["midnight"]);
    expect(pick("overdue")).toEqual(["late"]);
    expect(pick("all")).toEqual(["late", "tonight", "midnight", "someday", "far"]);
    expect(pick("completed")).toEqual(["newer", "older"]);
    expect(countTasks(tasks, "Africa/Addis_Ababa", now)).toEqual({ pending: 5, completedToday: 1, overdue: 1, dueToday: 1, upcoming: 1 });
  });

  it("combines filters and sorts, with undated tasks last", () => {
    expect(pick("all", { categoryId: "c-academic" })).toEqual(["far"]);
    expect(pick("all", { tag: "exam" })).toEqual(["late"]);
    expect(pick("all", { priority: "medium" })).toEqual(["tonight"]);
    expect(pick("all", { priority: "low", dueFrom: "2026-12-25" })).toEqual(["midnight", "far"]);
    expect(pick("all", { dueTo: "2026-12-24" })).toEqual(["late", "tonight"]);
    expect(pick("all", { sort: "due" })).toEqual(["late", "tonight", "midnight", "far", "someday"]);
    expect(pick("all", { sort: "due", descending: true })).toEqual(["far", "midnight", "tonight", "late", "someday"]);
    expect(pick("all", { sort: "title" })[0]).toBe("someday");
  });

  it("searches titles, tags and descriptions, best match first", () => {
    expect(pick("all", {}, "EXAM")).toEqual(["someday", "late"]);
    expect(pick("all", {}, "exam pens")).toEqual(["someday"]);
    expect(pick("all", {}, "calculator")).toEqual(["midnight"]);
    expect(pick("all", {}, "nothing")).toEqual([]);
  });

  it("orders tags by use", () => {
    const tagged = [makeTask({ id: "1", tags: ["b", "a"] }), makeTask({ id: "2", tags: ["B"] }), makeTask({ id: "3", tags: ["c"] })];
    expect(tagsByUse(tagged)).toEqual(["b", "a", "c"]);
  });
});

describe("showing changes before they are sent", () => {
  const at = "2026-12-24T09:00:00.000Z";
  const change = (edit: Record<string, unknown>, order: number) => ({ id: `op${order}`, at, order, label: "", ...edit }) as Change;

  it("applies a queue in order without touching the server's copy", () => {
    const original = makeTask({ id: "t", priorityOverridden: true, priorityScore: 90 });
    const server = new Map([["t", original]]);
    const frozen = structuredClone(original);
    const result = project(
      server,
      [
        change({ type: "task.update", taskId: "t", fields: { title: "New", categoryId: "c-academic", isCompleted: true } }, 1),
        change({ type: "step.add", taskId: "t", stepId: "s1", title: "One" }, 2),
        change({ type: "step.add", taskId: "t", stepId: "s2", title: "Two" }, 3),
        change({ type: "steps.order", taskId: "t", ids: ["s2", "s1"] }, 4),
        change({ type: "step.update", taskId: "t", stepId: "s1", fields: { isCompleted: true } }, 5),
        change({ type: "task.update", taskId: "t", fields: { priorityScore: null } }, 6),
        change({ type: "task.create", taskId: "n", fields: { title: "Made here" }, steps: [], interpret: "Made here" }, 7),
        change({ type: "task.delete", taskId: "missing" }, 8),
      ],
      CATEGORIES,
    );
    expect(result.get("t")).toMatchObject({ title: "New", categoryName: "Academic", completedAt: at, priorityOverridden: false, priorityScore: 20 });
    expect(result.get("t")!.subtasks.map((s) => [s.title, s.isCompleted])).toEqual([["Two", false], ["One", true]]);
    expect(result.get("n")).toMatchObject({ categoryName: "Personal", aiPending: true, priorityScore: 20 });
    expect(server.get("t")).toEqual(frozen);
  });

  it("shows a category's new name everywhere", () => {
    const renamed = [{ ...CATEGORIES[1]!, name: "Home" }];
    expect(project(new Map([["t", makeTask({ id: "t" })]]), [], renamed).get("t")!.categoryName).toBe("Home");
  });
});
