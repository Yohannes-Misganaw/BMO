"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cachedApi } from "@/lib/cached";
import { useLocalData } from "@/lib/local/context";
import type { DashboardData } from "@/lib/types";

export function useDailyPlan() {
  const { ready, online, pending } = useLocalData();
  const sent = ready && pending === 0;
  const [data, setData] = useState<DashboardData | null>(null);
  const [due, setDue] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);
  const lastPlan = useRef<Promise<void>>(Promise.resolve());

  const plan = useCallback(async () => {
    setGenerating(true);
    try {
      await api("/api/recommendations/daily", { method: "POST" });
      setData((await cachedApi<DashboardData>("/api/dashboard")).data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  }, []);

  const regenerate = useCallback(() => {
    lastPlan.current = lastPlan.current.then(plan);
    return lastPlan.current;
  }, [plan]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data: fresh, savedAt } = await cachedApi<DashboardData>("/api/dashboard");
        if (!active) return;
        setData(fresh);
        setError(null);
        setDue(fresh.recommendationDue && !savedAt);
      } catch (err) {
        if (active) setError((err as Error).message);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [online]);

  useEffect(() => {
    if (!due || !sent || !online || tried.current) return;
    const handle = setTimeout(() => {
      tried.current = true;
      void regenerate();
    }, 0);
    return () => clearTimeout(handle);
  }, [due, sent, online, regenerate]);

  return { data, generating, error, regenerate };
}
