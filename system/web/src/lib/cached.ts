import { api, ApiError } from "./api";

const PREFIX = "taps.cache.";

let generation = 0;

export type Cached<T> = { data: T; savedAt: string | null };

export function clearCache(): void {
  generation += 1;
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {
    return;
  }
}

export async function cachedApi<T>(path: string): Promise<Cached<T>> {
  const startedIn = generation;
  try {
    const data = await api<T>(path);
    try {
      if (startedIn === generation) window.localStorage.setItem(PREFIX + path, JSON.stringify({ data, savedAt: new Date().toISOString() }));
    } catch {
      return { data, savedAt: null };
    }
    return { data, savedAt: null };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 0) throw error;
    const saved = window.localStorage.getItem(PREFIX + path);
    if (!saved) throw error;
    return JSON.parse(saved) as Cached<T>;
  }
}
