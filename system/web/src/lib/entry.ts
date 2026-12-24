const KEY = "taps.entry";

export type Entry = { text: string; how: "read" | "form" };

let held: Entry | null = null;

export function handOverEntry(entry: Entry): void {
  held = entry;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(entry));
  } catch {
    return;
  }
}

export function takeEntry(): Entry | null {
  const entry = held;
  held = null;
  try {
    const saved = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return entry ?? (saved ? (JSON.parse(saved) as Entry) : null);
  } catch {
    return entry;
  }
}
