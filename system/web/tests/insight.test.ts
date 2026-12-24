import { describe, expect, it } from "vitest";
import { formatMinutes } from "@/lib/format";
import { doneByDay, dueByDay, greeting, homeNotes, oldestOverdue, pastDay } from "@/lib/home";
import { doneSince, groupTasks } from "@/lib/local/views";
import { priorityReasons } from "@/lib/reasons";
import { tasksHref, viewFrom } from "@/lib/tasks-url";
import { makeTask } from "./fixtures";

const timezone = "Africa/Addis_Ababa";
const now = Date.parse("2026-12-24T09:00:00Z");
const hours = (n: number) => new Date(now + n * 3_600_000).toISOString();
const due = (id: string, n: number) => makeTask({ id, dueAt: hours(n) });
const done = (id: string, n: number) => makeTask({ id, isCompleted: true, completedAt: hours(n) });
const ids = (tasks: { id: string }[]) => tasks.map((t) => t.id);

describe("grouping tasks", () => {
  it("separates what is late from what is due today", () => {
    const groups = groupTasks([due("tonight", 5), due("late", -5)], { view: "today", timezone, now });
    expect(groups.map((g) => [g.key, g.late, ids(g.tasks)])).toEqual([
      ["overdue", true, ["late"]],
      ["today", false, ["tonight"]],
    ]);
    expect(groupTasks([due("tonight", 5)], { view: "today", timezone, now })).toHaveLength(1);
  });

  it("puts upcoming tasks under their day in the user's time zone, soonest first", () => {
    const groups = groupTasks([due("later", 40), due("friday", 30), due("midnight", 12)], { view: "upcoming", timezone, now });
    expect(groups.map((g) => ids(g.tasks))).toEqual([["midnight", "friday"], ["later"]]);
  });

  it("keeps the order of the other views in one group", () => {
    expect(groupTasks([due("b", 2), due("a", 1)], { view: "all", timezone, now }).map((g) => ids(g.tasks))).toEqual([["b", "a"]]);
    expect(groupTasks([], { view: "all", timezone, now })).toEqual([]);
  });

  it("lists what was finished since a moment, latest first", () => {
    expect(ids(doneSince([done("old", -30), done("first", -3), done("last", -1), due("open", 1)], now - 5 * 3_600_000))).toEqual([
      "last",
      "first",
    ]);
  });
});

describe("the home page", () => {
  it("greets by the hour in the user's time zone", () => {
    const at = (time: string) => greeting(Date.parse(`2026-12-24T${time}:00Z`), timezone);
    expect([at("08:59"), at("09:00"), at("14:59"), at("15:00"), at("21:00")]).toEqual([
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good morning",
    ]);
  });

  it("counts finished and due tasks per local day", () => {
    const finished = [done("today", -1), done("yesterday", -13), done("too-old", -24 * 8), due("open", -1)];
    expect(doneByDay(finished, now, timezone, 3).map((d) => d.count)).toEqual([0, 1, 1]);
    const ahead = [due("late", -24), due("now", 1), due("tomorrow", 12), done("done", 1), due("far", 24 * 9)];
    expect(dueByDay(ahead, now, timezone, 3).map((d) => d.count)).toEqual([1, 1, 0]);
  });

  it("finds the oldest overdue task", () => {
    expect(oldestOverdue([due("a", -2), due("b", -50), due("c", 3), done("d", -90)], now)).toBe(now - 50 * 3_600_000);
    expect(oldestOverdue([due("c", 3), makeTask({ id: "undated" })], now)).toBeNull();
    expect(oldestOverdue([], now)).toBeNull();
  });

  it("names a past day", () => {
    const name = (n: number) => pastDay(now + n * 3_600_000, now, timezone);
    expect([name(-1), name(-13), name(-60), name(-61), name(-24 * 20)]).toEqual(["earlier today", "yesterday", "Tuesday", "Monday", "December 4"]);
  });

  it("mentions only what is worth mentioning", () => {
    const notes = (change: Partial<Parameters<typeof homeNotes>[0]>) =>
      homeNotes({ overdue: 0, oldest: null, plan: null, days: [], now, timezone, ...change }).map((n) => n.text);
    const days = (...counts: number[]) =>
      counts.map((count, index) => ({ at: Date.parse("2026-12-23T21:00:00Z") + index * 86_400_000, count }));

    expect(notes({})).toEqual([]);
    expect(notes({ overdue: 1, oldest: now - 3_600_000 })).toEqual(["1 task slipped past its date, earlier today"]);
    expect(notes({ plan: { plannedMinutes: 90, budgetMinutes: 120 } })).toEqual(["Your plan fits: 1 h 30 of work in 2 h of focus time"]);
    expect(notes({ plan: { plannedMinutes: 150, budgetMinutes: 120 } })).toEqual(["Your plan is over: 2 h 30 of work for 2 h of focus time"]);
    expect(notes({ days: days(1, 3, 2) })).toEqual(["Friday is your fullest day this week, with 3 tasks due"]);
    expect(notes({ days: days(3, 1, 2) })).toEqual(["Today is your fullest day this week, with 3 tasks due"]);
    expect(notes({ days: days(3, 3) })).toEqual([]);
    expect(notes({ days: days(1, 0) })).toEqual([]);
  });
});

describe("the reasons beside a score", () => {
  const texts = (dueAt: string | null, importance: number, estimatedMinutes: number | null) =>
    priorityReasons({ dueAt, importance, estimatedMinutes }, now).map((r) => r.text);

  it("explains the deadline, importance and length", () => {
    expect(texts(hours(10), 5, 180)).toEqual([
      "Due in 10 hours, and it climbs until then.",
      "Marked critical, which pushes it up.",
      "It takes about 3 h, a large part of the time left.",
    ]);
    expect(texts(hours(-1), 3, null)).toEqual(["The due date has passed, which pushes it up the most.", "Marked normal."]);
    expect(texts(hours(96), 1, 60)).toEqual([
      "Due in 4 days, and it climbs as the day gets closer.",
      "Marked trivial, which holds it down.",
      "It takes about 1 h, which fits before it is due.",
    ]);
    expect(texts(null, 3, 20)[2]).toBe("It takes about 20 min.");
  });
});

describe("links to tasks", () => {
  it("leaves out the default view and reads back what it writes", () => {
    expect(tasksHref({ view: "today" })).toBe("/tasks");
    expect(tasksHref({ view: "overdue", q: "a&b", task: "t1" })).toBe("/tasks?view=overdue&q=a%26b&task=t1");
    expect([viewFrom(new URLSearchParams("view=all")), viewFrom(new URLSearchParams("view=nonsense"))]).toEqual(["all", "today"]);
  });
});

describe("lengths", () => {
  it("writes hours and minutes", () => {
    expect([0, 45, 60, 65, 90, 150].map(formatMinutes)).toEqual([null, "45 min", "1 h", "1 h 05", "1 h 30", "2 h 30"]);
  });
});
