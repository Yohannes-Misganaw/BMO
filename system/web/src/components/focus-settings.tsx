"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Preferences } from "@/lib/types";

export function FocusSettings({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [hours, setHours] = useState("4");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ preferences: Preferences }>("/api/preferences")
      .then((res) => {
        setPrefs(res.preferences);
        setHours(String(Number((res.preferences.dailyFocusMinutes / 60).toFixed(2))));
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!prefs) return;
    const minutes = Math.round(Number(hours) * 60);
    if (!Number.isFinite(minutes) || minutes < 15 || minutes > 1440) {
      setError("Choose between 0.25 and 24 hours.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ dailyRecommendationTime: prefs.dailyRecommendationTime, dailyFocusMinutes: minutes }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!prefs) {
    return error ? (
      <p role="alert" className="mt-3 text-xs text-rose-700">
        {error}
      </p>
    ) : (
      <p className="mt-3 text-xs text-slate-500">Loading settings…</p>
    );
  }

  return (
    <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3 text-sm">
      <label>
        <span className="block text-xs font-medium text-slate-600">New plan each day at</span>
        <input
          type="time"
          value={prefs.dailyRecommendationTime}
          onChange={(e) => setPrefs({ ...prefs, dailyRecommendationTime: e.target.value })}
          required
          className="mt-1 rounded-lg border border-slate-300 bg-white px-2 py-1"
        />
      </label>
      <label>
        <span className="block text-xs font-medium text-slate-600">Focus time (hours)</span>
        <input
          type="number"
          min={0.25}
          max={24}
          step="any"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          required
          className="mt-1 w-24 rounded-lg border border-slate-300 bg-white px-2 py-1"
        />
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-200">
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          Save
        </button>
      </div>
      {error && (
        <p role="alert" className="w-full text-xs text-rose-700">
          {error}
        </p>
      )}
    </form>
  );
}
