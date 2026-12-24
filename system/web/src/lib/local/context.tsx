"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "../auth-context";
import type { Edit } from "./changes";
import { EMPTY_SNAPSHOT, type LocalSnapshot, LocalStore } from "./store";

type LocalData = LocalSnapshot & {
  edit: (...edits: Edit[]) => Promise<void>;
  dismiss: (noticeId: string) => Promise<void>;
  sync: () => Promise<void>;
};

const LocalDataContext = createContext<LocalData | null>(null);

const noSubscription = () => () => undefined;
const emptySnapshot = () => EMPTY_SNAPSHOT;

export function LocalDataProvider({ children }: { children: React.ReactNode }) {
  const { user, attachStore } = useAuth();
  const userId = user?.id ?? null;
  const [store, setStore] = useState<LocalStore | null>(null);

  useEffect(() => {
    if (!userId) return;
    const opened = attachStore(userId);
    const handle = setTimeout(() => setStore(opened), 0);
    return () => {
      clearTimeout(handle);
      setStore(null);
      attachStore(null);
    };
  }, [userId, attachStore]);

  const snapshot = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    store?.getSnapshot ?? emptySnapshot,
    emptySnapshot,
  );
  const value = useMemo<LocalData>(
    () => ({
      ...snapshot,
      edit: async (...edits) => store?.edit(...edits),
      dismiss: async (noticeId) => store?.dismiss(noticeId),
      sync: async () => store?.sync(),
    }),
    [snapshot, store],
  );
  return <LocalDataContext.Provider value={value}>{children}</LocalDataContext.Provider>;
}

export function useLocalData(): LocalData {
  const data = useContext(LocalDataContext);
  if (!data) throw new Error("useLocalData must be used inside LocalDataProvider");
  return data;
}
