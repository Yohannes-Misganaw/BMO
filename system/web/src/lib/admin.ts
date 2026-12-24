import { useCallback, useEffect, useState } from "react";
import { ApiError, request, toApiError } from "./api";
import type { AuthResponse } from "./types";

const STORAGE_KEY = "taps.admin";
const SIGNED_OUT = "taps:admin-signed-out";

export const adminToken = () => window.sessionStorage.getItem(STORAGE_KEY);

export function endAdminSession(): void {
  window.sessionStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event(SIGNED_OUT));
}

export function onAdminSignedOut(listener: () => void): () => void {
  window.addEventListener(SIGNED_OUT, listener);
  return () => window.removeEventListener(SIGNED_OUT, listener);
}

export async function adminLogin(identifier: string, password: string): Promise<void> {
  const res = await request(
    "/api/auth/admin/login",
    { method: "POST", body: JSON.stringify({ identifier, password }) },
    undefined,
  );
  if (!res.ok) throw await toApiError(res);
  window.sessionStorage.setItem(STORAGE_KEY, ((await res.json()) as AuthResponse).accessToken);
}

export async function adminLogout(): Promise<void> {
  await request("/api/auth/logout", { method: "POST" }, adminToken() ?? undefined).catch(() => undefined);
  endAdminSession();
}

export async function adminApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await request(`/api/admin${path}`, init, adminToken() ?? undefined);
  if (!res.ok) {
    if (res.status === 401) endAdminSession();
    throw await toApiError(res);
  }
  return (await res.json()) as T;
}

export function useAdminData<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    adminApi<T>(path)
      .then((body) => {
        if (!active) return;
        setData(body);
        setError(null);
      })
      .catch((err: ApiError) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload, setData };
}

export type AdminOverview = {
  users: { total: number; activeToday: number; activeThisWeek: number; suspended: number } | null;
  uptime: { startedAt: string; availability: { since: string; ratio: number } | null } | null;
  aiUsage: {
    days: { date: string; calls: number; providerCalls: number; tokens: number; cost: number }[];
    operationsToday: { operation: string; calls: number }[];
    prices: { inputPerMillion: number; outputPerMillion: number };
  } | null;
  aiService: { up: boolean; llm: boolean };
};

export type AdminUser = {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  role: "user" | "admin";
  status: "active" | "suspended";
  suspensionReason: string | null;
  suspendedAt: string | null;
  deletionScheduledAt: string | null;
  createdAt: string;
  lastActiveAt: string | null;
  taskCount: number;
  aiCallsToday: number;
};

export type QuotaGroup = "parse" | "recommend" | "reminders";

export type AdminAction = {
  id: string;
  admin: string;
  action: "suspend" | "lift_suspension" | "update_quotas";
  targetUserId: string | null;
  targetUsername: string | null;
  reason: string | null;
  details: Partial<Record<QuotaGroup, { from: number; to: number }>>;
  createdAt: string;
};

export type AdminQuotas = {
  limits: Record<QuotaGroup, number>;
  users: { userId: string; username: string; group: QuotaGroup; used: number; limit: number; status: "near" | "reached" }[];
  hasUsage: boolean;
};

export type LoggedError = {
  id: string;
  source: string;
  message: string;
  occurrences: number;
  firstAt: string;
  lastAt: string;
};

export const QUOTA_LABELS: Record<QuotaGroup, { name: string; detail: string }> = {
  parse: { name: "Task entry", detail: "Natural-language entry and re-evaluation" },
  recommend: { name: "Daily plans", detail: "Generating and refreshing the daily plan" },
  reminders: { name: "Reminders", detail: "Planning when to remind and what to say" },
};
