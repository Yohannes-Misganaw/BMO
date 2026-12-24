export type Cursor = { since: string | null; page: { next: string; xid: string; taskId: string } | null };

const CURSOR = /^(\d{1,19})?(?:\.(\d{1,19})\.(\d{1,19})\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))?$/;

export function readCursor(raw: string | null): Cursor {
  const match = raw ? CURSOR.exec(raw) : null;
  if (!match) return { since: null, page: null };
  const [, since, next, xid, taskId] = match;
  return { since: since ?? null, page: next && xid && taskId ? { next, xid, taskId } : null };
}

export function writeCursor({ since, page }: Cursor): string {
  return `${since ?? ""}${page ? `.${page.next}.${page.xid}.${page.taskId}` : ""}`;
}
