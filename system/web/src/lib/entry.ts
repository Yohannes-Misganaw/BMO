const KEY = "taps.entry";

export type Entry = { userId: string; text: string; how: "read" | "form" };

let held: Entry | null = null;

export function handOverEntry(entry: Entry): void {
  held = entry;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(entry));
  } catch {
    return;
  }
}

export function clearEntry(): void {
  held = null;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    return;
  }
}

function pendingEntry(): Entry | null {
  if (held) return held;
  try {
    const saved = window.sessionStorage.getItem(KEY);
    return saved ? (JSON.parse(saved) as Entry) : null;
  } catch {
    return null;
  }
}

export function takeEntry(userId: string): Entry | null {
  const entry = pendingEntry();
  clearEntry();
  return entry?.userId === userId ? entry : null;
}
