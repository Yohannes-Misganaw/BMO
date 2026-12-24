import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalDatabase } from "@/lib/local/database";
import type { ChangeResult } from "@/lib/local/notices";
import { LocalStore } from "@/lib/local/store";
import type { Task } from "@/lib/types";
import { CATEGORIES, makeTask, USER } from "./fixtures";

type Sent = { id: string; type: string; taskId: string; fields?: Partial<Task>; seen?: Record<string, string> };
type Body = { clientId: string; cursor: string | null; changes: Sent[] };

class FakeServer {
  tasks = new Map<string, Task>();
  received: Sent[] = [];
  requests: Body[] = [];
  failure: "none" | "unreachable" | "lost-response" | "signed-out" | "broken" = "none";
  answers = new Map<string, Partial<ChangeResult>>();
  pages: { tasks: Task[]; reset: boolean }[] = [];
  beforeAnswer: (() => Promise<void>) | null = null;

  readonly fetch = async (_url: unknown, init: RequestInit): Promise<Response> => {
    if (this.failure === "unreachable") throw new TypeError("Failed to fetch");
    if (this.failure === "signed-out") return Response.json({ error: { message: "Session has been revoked" } }, { status: 401 });
    if (this.failure === "broken") return Response.json({}, { status: 500 });
    const body = JSON.parse(String(init.body)) as Body;
    this.requests.push(body);
    for (const change of body.changes) {
      const seen = this.received.some((c) => c.id === change.id);
      this.received.push(change);
      if (seen) continue;
      const task = this.tasks.get(change.taskId) ?? makeTask({ id: change.taskId });
      if (change.type === "task.delete") this.tasks.delete(change.taskId);
      else this.tasks.set(change.taskId, { ...task, ...change.fields });
    }
    await this.beforeAnswer?.();
    if (this.failure === "lost-response") throw new TypeError("Failed to fetch");
    const page = this.pages.shift();
    return Response.json({
      results: body.changes.map((c) => ({ id: c.id, status: "applied", ...this.answers.get(c.type) })),
      tasks: page?.tasks ?? [...this.tasks.values()],
      deleted: [],
      categories: CATEGORIES,
      user: USER,
      reset: page?.reset ?? body.cursor === null,
      cursor: String(this.requests.length),
      hasMore: this.pages.length > 0,
    });
  };
}

let server: FakeServer;
let stores: LocalStore[];
const onSignedOut = vi.fn();

async function openStore(): Promise<LocalStore> {
  const store = new LocalStore(USER.id, { onUser: () => undefined, onSignedOut });
  stores.push(store);
  await store.open();
  return store;
}
const titles = (store: LocalStore) => [...store.getSnapshot().tasks.values()].map((t) => t.title);
const settled = (store: LocalStore) => vi.waitFor(() => expect(store.getSnapshot()).toMatchObject({ ready: true, pending: 0 }));
const rename = (title: string) => ({ type: "task.update", taskId: "t", fields: { title } }) as const;

beforeEach(async () => {
  server = new FakeServer();
  server.tasks.set("t", makeTask({ id: "t", title: "Original" }));
  stores = [];
  onSignedOut.mockReset();
  const storage = new Map([["taps.tokens", JSON.stringify({ accessToken: "a", refreshToken: "r" })]]);
  const page = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", server.fetch);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  stores.forEach((store) => store.close());
  await LocalDatabase.remove(USER.id);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("working without a connection", () => {
  it("keeps changes through a restart and sends them in order", async () => {
    await settled(await openStore());
    server.failure = "unreachable";
    const store = stores[0]!;
    await store.edit(rename("First"));
    await store.edit(rename("Second"));
    await vi.waitFor(() => expect(store.getSnapshot()).toMatchObject({ online: false, pending: 2 }));
    expect(titles(store)).toEqual(["Second"]);
    expect([...store.getSnapshot().waiting]).toEqual(["t"]);
    store.close();

    const reopened = await openStore();
    expect(reopened.getSnapshot().ready).toBe(true);
    expect(titles(reopened)).toEqual(["Second"]);
    server.failure = "none";
    await reopened.sync();
    await reopened.sync();
    expect(reopened.getSnapshot()).toMatchObject({ online: true, pending: 0, waiting: new Set() });
    expect(server.received.map((c) => c.fields!.title)).toEqual(["First", "Second"]);
    expect(server.requests.every((r) => r.clientId === server.requests[0]!.clientId)).toBe(true);
  });

  it("sends a change again under the same id when the answer was lost", async () => {
    const store = await openStore();
    await settled(store);
    server.failure = "lost-response";
    await store.edit(rename("Once"));
    await vi.waitFor(() => expect(store.getSnapshot().online).toBe(false));
    server.failure = "none";
    await store.sync();
    await settled(store);
    expect(server.received.length).toBeGreaterThan(1);
    expect(new Set(server.received.map((c) => c.id)).size).toBe(1);
  });

  it("keeps an edit that is made while another one is being sent", async () => {
    const store = await openStore();
    await settled(store);
    server.beforeAnswer = async () => {
      server.beforeAnswer = null;
      await Promise.race([store.edit(rename("During")), new Promise((r) => setTimeout(r, 20))]);
    };
    await store.edit(rename("Before"));
    await settled(store);
    expect(titles(store)).toEqual(["During"]);
    expect(server.received.map((c) => c.fields!.title)).toEqual(["Before", "During"]);
  });

  it("keeps changes and says so when the server fails", async () => {
    const store = await openStore();
    await settled(store);
    server.failure = "broken";
    await store.edit(rename("Waiting"));
    await vi.waitFor(() => expect(store.getSnapshot().trouble).not.toBeNull());
    expect(store.getSnapshot()).toMatchObject({ online: true, pending: 1 });
  });

  it("keeps unsent changes when the session has ended", async () => {
    const store = await openStore();
    await settled(store);
    server.failure = "signed-out";
    await store.edit(rename("Unsent"));
    await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    store.close();
    server.failure = "none";
    window.localStorage.setItem("taps.tokens", JSON.stringify({ accessToken: "b", refreshToken: "r" }));
    await settled(await openStore());
    expect(server.tasks.get("t")!.title).toBe("Unsent");
  });

  it("still works, with a warning, when the browser refuses to store data", async () => {
    vi.spyOn(LocalDatabase, "open").mockRejectedValue(new Error("Not allowed"));
    const store = await openStore();
    await settled(store);
    await store.edit(rename("In memory"));
    await settled(store);
    expect(store.getSnapshot().durable).toBe(false);
    expect(server.tasks.get("t")!.title).toBe("In memory");
  });
});

describe("staying in step", () => {
  it("shows an edit from one tab in the other", async () => {
    const [one, two] = [await openStore(), await openStore()];
    await Promise.all([settled(one), settled(two)]);
    server.failure = "unreachable";
    await one.edit(rename("From tab one"));
    await vi.waitFor(() => expect(titles(two)).toEqual(["From tab one"]));
    expect(two.getSnapshot().pending).toBe(1);
  });

  it("drops tasks that are gone after a complete reload in several pages", async () => {
    const store = await openStore();
    await settled(store);
    await store.sync();
    server.tasks.clear();
    server.pages = [
      { reset: true, tasks: [makeTask({ id: "x" })] },
      { reset: true, tasks: [makeTask({ id: "y" })] },
    ];
    await store.sync();
    expect(titles(store)).toEqual(["x", "y"]);
    store.close();
    server.failure = "unreachable";
    expect(titles(await openStore())).toEqual(["x", "y"]);
  });

  it("tells the server which version of the task the user was looking at", async () => {
    server.tasks.set("t", makeTask({ id: "t", fieldTimes: { title: "now" } }));
    const store = await openStore();
    await settled(store);
    await store.edit(rename("From the list"), { ...rename("From a form opened earlier"), seen: { title: "before" } });
    await settled(store);
    expect(server.received.map((c) => c.seen)).toEqual([{ title: "now" }, { title: "before" }]);
  });

  it("does not send one account's changes with another account's session", async () => {
    const signedInAs = (sub: string) =>
      window.localStorage.setItem(
        "taps.tokens",
        JSON.stringify({ accessToken: `h.${btoa(JSON.stringify({ sub }))}.s`, refreshToken: "r" }),
      );
    signedInAs(USER.id);
    const store = await openStore();
    await settled(store);
    signedInAs("user-2");
    await store.edit(rename("Private"));
    await store.sync();
    expect(server.received).toEqual([]);
    expect(store.getSnapshot().pending).toBe(1);
    signedInAs(USER.id);
    server.beforeAnswer = async () => {
      server.beforeAnswer = null;
      signedInAs("user-2");
    };
    await store.sync();
    expect(store.getSnapshot().pending).toBe(1);
    signedInAs(USER.id);
    await store.sync();
    await settled(store);
    expect(server.tasks.get("t")!.title).toBe("Private");
  });

  it("warns when tasks can no longer be stored on the device", async () => {
    const store = await openStore();
    await settled(store);
    vi.spyOn(LocalDatabase.prototype, "save").mockRejectedValue(new Error("Quota exceeded"));
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({ durable: false, trouble: null });
  });

  it("explains overwritten values until they are dismissed", async () => {
    server.answers.set("task.update", {
      title: "Theirs",
      overwritten: [{ field: "title", winner: "other-device", kept: "Theirs", lost: "Mine" }],
    });
    const store = await openStore();
    await settled(store);
    await store.edit(rename("Mine"));
    await settled(store);
    const text = "“Theirs”: the title is now “Theirs”, set on another device. Your “Mine” was replaced.";
    expect(store.getSnapshot().notices.map((n) => n.text)).toEqual([text]);
    await vi.waitFor(async () => expect((await (await LocalDatabase.open(USER.id)).load()).notices).toHaveLength(1));
    store.close();
    const reopened = await openStore();
    expect(reopened.getSnapshot().notices).toHaveLength(1);
    await reopened.dismiss(reopened.getSnapshot().notices[0]!.id);
    reopened.close();
    expect((await openStore()).getSnapshot().notices).toEqual([]);
  });

  it("sends a long queue in several requests", async () => {
    const store = await openStore();
    await settled(store);
    const before = server.requests.length;
    await store.edit(...Array.from({ length: 120 }, (_, n) => rename(`Title ${n}`)));
    await settled(store);
    expect(server.requests.slice(before).map((r) => r.changes.length).filter(Boolean)).toEqual([50, 50, 20]);
    expect(titles(store)).toEqual(["Title 119"]);
  });
});
