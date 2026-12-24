"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, loadTokens, saveTokens } from "./api";
import { clearCache } from "./cached";
import { clearEntry } from "./entry";
import { setFlash } from "./flash";
import { LocalDatabase } from "./local/database";
import { LocalStore } from "./local/store";
import type { AuthResponse, User } from "./types";

type RegisterInput = { email: string; username: string; password: string; displayName?: string };

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string, restore?: boolean) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<boolean>;
  forget: (options?: { discardChanges?: boolean }) => Promise<void>;
  setUser: (user: User) => void;
  attachStore: (userId: string | null) => LocalStore | null;
};

const USER_KEY = "taps.user";
const AuthContext = createContext<AuthState | null>(null);

function rememberedUser(): User | null {
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function rememberUser(user: User | null): void {
  try {
    if (user) window.localStorage.setItem(USER_KEY, JSON.stringify(user));
    else window.localStorage.removeItem(USER_KEY);
  } catch (error) {
    console.error("Could not remember the user on this device", error);
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const store = useRef<LocalStore | null>(null);

  const setUser = useCallback((next: User) => {
    rememberUser(next);
    setCurrentUser((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);

  const forget = useCallback(async ({ discardChanges = false } = {}) => {
    const open = store.current;
    const unsent = open?.getSnapshot().pending ?? 0;
    open?.close();
    store.current = null;
    saveTokens(null);
    rememberUser(null);
    clearCache();
    clearEntry();
    if (open && (discardChanges || unsent === 0)) await LocalDatabase.remove(open.userId).catch(() => undefined);
    setCurrentUser(null);
  }, []);

  const attachStore = useCallback(
    (userId: string | null) => {
      store.current?.close();
      store.current = null;
      if (!userId) return null;
      const opened = new LocalStore(userId, {
        onUser: setUser,
        onSignedOut: () => {
          const { pending: unsent, durable } = opened.getSnapshot();
          const changes = `${unsent} unsent ${unsent === 1 ? "change" : "changes"}`;
          setFlash(
            unsent
              ? durable
                ? `You were signed out. ${changes} ${unsent === 1 ? "is" : "are"} kept on this device until you sign in again.`
                : `You were signed out. ${changes} could not be kept, because this browser does not let TaPS store tasks.`
              : "You were signed out. Sign in to continue.",
          );
          void forget();
        },
      });
      store.current = opened;
      void opened.open();
      return opened;
    },
    [setUser, forget],
  );

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      await Promise.resolve();
      if (cancelled) return;
      const remembered = loadTokens() ? rememberedUser() : null;
      if (remembered) {
        setCurrentUser(remembered);
        setLoading(false);
        return;
      }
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
  }, [setUser]);

  useEffect(() => {
    const changedElsewhere = (event: StorageEvent) => {
      if (event.key !== USER_KEY && event.key !== null) return;
      const remembered = rememberedUser();
      if (!remembered || remembered.id !== store.current?.userId) clearEntry();
      setCurrentUser(remembered);
    };
    window.addEventListener("storage", changedElsewhere);
    return () => window.removeEventListener("storage", changedElsewhere);
  }, []);

  const accept = useCallback(
    (res: AuthResponse) => {
      saveTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
      setUser(res.user);
    },
    [setUser],
  );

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

  const logout = useCallback(async () => {
    await store.current?.sync();
    const unsent = store.current?.getSnapshot().pending ?? 0;
    if (unsent) {
      const changes = unsent === 1 ? "1 change has" : `${unsent} changes have`;
      if (!window.confirm(`${changes} not reached your account yet. Signing out now discards them. Sign out anyway?`)) {
        return false;
      }
    }
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    await forget({ discardChanges: true });
    return true;
  }, [forget]);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, forget, setUser, attachStore }),
    [user, loading, login, register, logout, forget, setUser, attachStore],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
