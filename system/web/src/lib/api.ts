import type { AuthResponse } from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const STORAGE_KEY = "taps.tokens";

type Tokens = { accessToken: string; refreshToken: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function loadTokens(): Tokens | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}

export function accountOf(tokens: Tokens | null): string | null {
  try {
    const payload = tokens?.accessToken.split(".")[1]?.replaceAll("-", "+").replaceAll("_", "/");
    return payload ? ((JSON.parse(atob(payload)) as { sub?: string }).sub ?? null) : null;
  } catch {
    return null;
  }
}

export function saveTokens(tokens: Tokens | null): void {
  if (tokens) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  else window.localStorage.removeItem(STORAGE_KEY);
}

type Refresh = "renewed" | "signed-out" | "unreachable" | "failed";

let refreshInFlight: Promise<Refresh> | null = null;

async function renewTokens(used: Tokens): Promise<Refresh> {
  const stored = loadTokens();
  if (!stored) return "signed-out";
  if (stored.accessToken !== used.accessToken) return "renewed";
  try {
    const res = await fetch(`${API_URL}/api/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: stored.refreshToken }),
    });
    if (loadTokens()?.refreshToken !== stored.refreshToken) return loadTokens() ? "renewed" : "signed-out";
    if (res.status === 401 || res.status === 403) {
      saveTokens(null);
      return "signed-out";
    }
    if (!res.ok) return "failed";
    const body = (await res.json()) as AuthResponse;
    saveTokens({ accessToken: body.accessToken, refreshToken: body.refreshToken });
    return "renewed";
  } catch {
    return "unreachable";
  }
}

function refreshTokens(used: Tokens): Promise<Refresh> {
  const inTurn = async (): Promise<Refresh> =>
    navigator.locks ? await navigator.locks.request("taps-refresh", () => renewTokens(used)) : await renewTokens(used);
  refreshInFlight ??= inTurn().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

const unreachable = () => new ApiError(0, "network_error", "Cannot reach the server. Check your connection.");

export async function request(path: string, init: RequestInit, accessToken: string | undefined): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);

  try {
    return await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw unreachable();
  }
}

export async function toApiError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => ({}));
  const error = (body as { error?: { code?: string; message?: string; details?: unknown } }).error;
  return new ApiError(res.status, error?.code ?? "error", describe(error, res.status), error?.details);
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const tokens = loadTokens();
  let res = await request(path, init, tokens?.accessToken);
  if (res.status === 401 && tokens) {
    const refresh = await refreshTokens(tokens);
    if (refresh === "unreachable") throw unreachable();
    if (refresh === "failed") throw new ApiError(503, "refresh_failed", "The server has a problem right now. Try again soon.");
    if (refresh === "renewed" && accountOf(loadTokens()) === accountOf(tokens)) res = await request(path, init, loadTokens()?.accessToken);
  }
  if (!res.ok) throw await toApiError(res);
  return res;
}

function describe(error: { message?: string; details?: unknown } | undefined, status: number): string {
  if (Array.isArray(error?.details)) {
    const issue = error.details[0] as { message?: string } | undefined;
    if (issue?.message) return issue.message;
  }
  return error?.message ?? `Request failed (${status})`;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await send(path, init);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export async function apiBlob(path: string): Promise<Blob> {
  return (await send(path, {})).blob();
}
