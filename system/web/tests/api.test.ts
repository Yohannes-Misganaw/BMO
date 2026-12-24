import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { cachedApi, clearCache } from "@/lib/cached";

const storage = new Map<string, string>();
const remember = (accessToken: string) =>
  storage.set("taps.tokens", JSON.stringify({ accessToken, refreshToken: `${accessToken}-refresh` }));
const sessionOf = () => (JSON.parse(storage.get("taps.tokens")!) as { accessToken: string }).accessToken;

let answer: (url: string, token: string | null) => Promise<Response>;

beforeEach(() => {
  storage.clear();
  const localStorage = new Proxy(
    {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    },
    { ownKeys: () => [...storage.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
  );
  vi.stubGlobal("window", { localStorage });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => answer(url, new Headers(init.headers).get("authorization")));
});
afterEach(() => vi.unstubAllGlobals());

const denied = () => Response.json({ error: { message: "Expired" } }, { status: 401 });

it("does not call a failing server unreachable when a session cannot be renewed", async () => {
  remember("old");
  answer = async (url) => (url.endsWith("/refresh") ? Response.json({}, { status: 500 }) : denied());
  await expect(api("/api/tasks")).rejects.toMatchObject({ status: 503 });
  expect(sessionOf()).toBe("old");
});

it("keeps a newer sign-in when an older renewal is refused", async () => {
  remember("old");
  answer = async (url, token) => {
    if (url.endsWith("/refresh")) {
      remember("new");
      return denied();
    }
    return token === "Bearer new" ? Response.json({ ok: true }) : denied();
  };
  expect(await api("/api/tasks")).toEqual({ ok: true });
  expect(sessionOf()).toBe("new");
});

it("does not save an answer that arrives after signing out", async () => {
  remember("old");
  let arrive = () => undefined as void;
  answer = () => new Promise((resolve) => (arrive = () => resolve(Response.json({ secret: 1 }))));
  const first = cachedApi("/api/dashboard");
  clearCache();
  arrive();
  await first;
  expect([...storage.keys()]).toEqual(["taps.tokens"]);

  const second = cachedApi("/api/dashboard");
  arrive();
  await second;
  answer = async () => {
    throw new TypeError("Failed to fetch");
  };
  expect((await cachedApi("/api/dashboard")).data).toEqual({ secret: 1 });
});
