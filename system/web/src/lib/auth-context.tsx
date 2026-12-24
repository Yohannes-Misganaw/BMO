"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError, loadTokens, saveTokens } from "./api";
import type { AuthResponse, User } from "./types";

type RegisterInput = { email: string; username: string; password: string; displayName?: string };

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string, restore?: boolean) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  forget: () => void;
  setUser: (user: User) => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      if (loadTokens()) {
        try {
          const res = await api<{ user: User }>("/api/auth/me");
          if (!cancelled) setUser(res.user);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) saveTokens(null);
        }
      }
      if (!cancelled) setLoading(false);
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const accept = useCallback((res: AuthResponse) => {
    saveTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
    setUser(res.user);
  }, []);

  const login = useCallback(
    async (identifier: string, password: string, restore = false) => {
      accept(
        await api<AuthResponse>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ identifier, password, restore }),
        }),
      );
    },
    [accept],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      accept(
        await api<AuthResponse>("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ ...input, timezone }),
        }),
      );
    },
    [accept],
  );

  const forget = useCallback(() => {
    saveTokens(null);
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    forget();
  }, [forget]);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, forget, setUser }),
    [user, loading, login, register, logout, forget],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
