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

export function saveTokens(tokens: Tokens | null): void {
  if (tokens) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  else window.localStorage.removeItem(STORAGE_KEY);
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const tokens = loadTokens();
  if (!tokens) return false;
  refreshInFlight ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      });
      if (!res.ok) {
        saveTokens(null);
        return false;
      }
      const body = (await res.json()) as AuthResponse;
      saveTokens({ accessToken: body.accessToken, refreshToken: body.refreshToken });
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function request(path: string, init: RequestInit, accessToken: string | undefined): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);

  try {
    return await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "network_error", "Cannot reach the server. Check your connection.");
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
  if (res.status === 401 && tokens && (await refreshTokens())) {
    res = await request(path, init, loadTokens()?.accessToken);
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
