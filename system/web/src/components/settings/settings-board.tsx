"use client";

import { useEffect, useState } from "react";
import { failure, type Status, StatusLine } from "@/components/ui";
import { api } from "@/lib/api";
import { cachedApi } from "@/lib/cached";
import type { CategoryOverride, Preferences } from "@/lib/types";
import { CategoriesPanel } from "./categories-panel";
import { FocusTimePanel } from "./focus-time-panel";
import { CategoryRulesPanel, RemindersPanel } from "./notification-settings";
import { ReviewDayPanel } from "./review-day-panel";

type Loaded = { preferences: Preferences; categoryOverrides: CategoryOverride[] };

export type SavePreferences = (changes: Partial<Preferences>) => Promise<void>;

export function SettingsBoard() {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [overrides, setOverrides] = useState<CategoryOverride[]>([]);
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    api<Loaded>("/api/preferences")
      .then((loaded) => {
        setPrefs(loaded.preferences);
        setOverrides(loaded.categoryOverrides);
      })
      .catch((error) => setStatus(failure(error)));
  }, []);

  const save: SavePreferences = async (changes) => {
    const res = await api<{ preferences: Preferences }>("/api/preferences", { method: "PATCH", body: JSON.stringify(changes) });
    setPrefs(res.preferences);
    void cachedApi("/api/preferences").catch(() => undefined);
  };

  async function resetReminders() {
    const loaded = await api<Loaded>("/api/preferences/notifications/reset", { method: "POST" });
    setPrefs(loaded.preferences);
    setOverrides(loaded.categoryOverrides);
    setVersion((v) => v + 1);
    return loaded.preferences;
  }

  return (
    <div className="grid min-w-0 flex-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-[1fr_1.25fr_1fr]">
      {prefs ? (
        <>
          <div className="flex min-w-0 flex-col gap-5">
            <FocusTimePanel prefs={prefs} onSave={save} />
            <ReviewDayPanel prefs={prefs} onSave={save} />
          </div>
          <RemindersPanel prefs={prefs} onSave={save} onReset={resetReminders} />
        </>
      ) : (
        <div className="xl:col-span-2">{status ? <StatusLine status={status} /> : <p className="text-ink-2">Loading settings…</p>}</div>
      )}
      <div className="flex min-w-0 flex-col gap-5 md:col-span-2 xl:col-span-1">
        {prefs && <CategoryRulesPanel prefs={prefs} overrides={overrides} version={version} onChange={setOverrides} />}
        <CategoriesPanel />
      </div>
    </div>
  );
}
