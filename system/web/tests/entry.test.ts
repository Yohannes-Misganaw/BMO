import { afterEach, beforeEach, expect, it, vi } from "vitest";

const storage = new Map<string, string>();
const openTab = async () => {
  vi.resetModules();
  return import("@/lib/entry");
};

beforeEach(() => {
  storage.clear();
  const sessionStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  vi.stubGlobal("window", { sessionStorage });
});
afterEach(() => vi.unstubAllGlobals());

const entry = { userId: "sam", text: "Call the doctor", how: "read" } as const;

it("hands an entry over once, also after a reload", async () => {
  const before = await openTab();
  before.handOverEntry(entry);
  expect(before.takeEntry("sam")).toEqual(entry);
  expect(before.takeEntry("sam")).toBeNull();
  before.handOverEntry(entry);
  expect((await openTab()).takeEntry("sam")).toEqual(entry);
});

it("never gives one user's entry to the next, and forgets it", async () => {
  const tab = await openTab();
  tab.handOverEntry(entry);
  expect(tab.takeEntry("alex")).toBeNull();
  expect(tab.takeEntry("sam")).toBeNull();
  tab.handOverEntry(entry);
  expect((await openTab()).takeEntry("alex")).toBeNull();
  expect(storage.size).toBe(0);
});

it("leaves nothing behind when cleared", async () => {
  const tab = await openTab();
  tab.handOverEntry(entry);
  tab.clearEntry();
  expect(storage.size).toBe(0);
  expect(tab.takeEntry("sam")).toBeNull();
});
