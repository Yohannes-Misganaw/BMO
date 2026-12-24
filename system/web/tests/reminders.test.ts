import { expect, it, vi } from "vitest";
import { dismissAll } from "@/lib/reminders";
import type { AppNotification } from "@/lib/types";

const PAGE = 2;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 9, minute)).toISOString();
const reminder = (minute: number, inApp = true): AppNotification => ({
  id: `r${minute}`,
  task: { id: "t", title: "Task", dueAt: null, isCompleted: false },
  message: "",
  source: "rules",
  deliveredAt: at(minute),
  readAt: null,
  channels: { inApp, browser: false, push: false },
});

function serve(reminders: AppNotification[]) {
  const kept = new Map([...reminders].sort((a, b) => b.deliveredAt.localeCompare(a.deliveredAt)).map((r) => [r.id, r]));
  const load = vi.fn(async (before: string | null) => {
    const older = [...kept.values()].filter((r) => before === null || r.deliveredAt < before);
    return { notifications: older.slice(0, PAGE), unreadCount: 0, hasMore: older.length > PAGE };
  });
  return { kept, load };
}

it("dismisses every page, past reminders that are not shown in the app", async () => {
  const { kept, load } = serve([reminder(1), reminder(2), reminder(3, false), reminder(4, false), reminder(5), reminder(6), reminder(7)]);
  await dismissAll(at(7), load, async (item) => void kept.delete(item.id));
  expect([...kept.keys()]).toEqual(["r4", "r3"]);
});

it("keeps a reminder that arrived after the list was shown", async () => {
  const { kept, load } = serve([reminder(1), reminder(2), reminder(3), reminder(9)]);
  await dismissAll(at(3), load, async (item) => void kept.delete(item.id));
  expect([...kept.keys()]).toEqual(["r9"]);
});

it("tries each reminder once when the server keeps returning them", async () => {
  const { load } = serve([reminder(1), reminder(2), reminder(3)]);
  const dismiss = vi.fn(async () => undefined);
  await dismissAll(at(3), load, dismiss);
  expect(dismiss).toHaveBeenCalledTimes(3);

  const samePage = { notifications: [reminder(2), reminder(1)], unreadCount: 0, hasMore: true };
  dismiss.mockClear();
  await dismissAll(at(3), async () => samePage, dismiss);
  expect(dismiss).toHaveBeenCalledTimes(2);
});

it("stops at the first failure", async () => {
  const { load } = serve([reminder(1), reminder(2), reminder(3)]);
  const dismiss = vi.fn(async () => Promise.reject(new Error("Not reachable")));
  await expect(dismissAll(at(3), load, dismiss)).rejects.toThrow("Not reachable");
  expect(dismiss).toHaveBeenCalledTimes(1);
});
