import type { AppNotification } from "./types";

export type NotificationPage = { notifications: AppNotification[]; unreadCount: number; hasMore: boolean };

export async function dismissAll(
  newest: string,
  load: (before: string | null) => Promise<NotificationPage>,
  dismiss: (item: AppNotification) => Promise<void>,
): Promise<void> {
  const tried = new Set<string>();
  let before: string | null = null;
  while (true) {
    const { notifications, hasMore } = await load(before);
    const left = notifications.filter((n) => n.channels.inApp && n.deliveredAt <= newest && !tried.has(n.id));
    for (const item of left) {
      tried.add(item.id);
      await dismiss(item);
    }
    const last = notifications.at(-1)?.deliveredAt;
    if (!hasMore || !last) return;
    if (left.length > 0) continue;
    if (before !== null && last >= before) return;
    before = last;
  }
}
