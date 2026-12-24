import { accountOf, api, ApiError, loadTokens } from "../api";
import { newId } from "../ids";
import type { Category, Task, User } from "../types";
import { type Change, type Edit, project } from "./changes";
import { LocalDatabase } from "./database";
import { type ChangeResult, type Notice, noticesFor } from "./notices";

const POLL_MS = 8000;
const MAX_BATCH = 50;
const MAX_BATCH_CHARS = 250_000;

type SyncResponse = {
  results: ChangeResult[];
  tasks: Task[];
  deleted: string[];
  categories: Category[];
  user: User;
  reset: boolean;
  cursor: string;
  hasMore: boolean;
};

export type LocalSnapshot = {
  ready: boolean;
  tasks: ReadonlyMap<string, Task>;
  categories: Category[];
  notices: Notice[];
  pending: number;
  waiting: ReadonlySet<string>;
  online: boolean;
  syncing: boolean;
  trouble: string | null;
  lastSyncedAt: string | null;
  durable: boolean;
};

export const EMPTY_SNAPSHOT: LocalSnapshot = {
  ready: false,
  tasks: new Map(),
  categories: [],
  notices: [],
  pending: 0,
  waiting: new Set(),
  online: true,
  syncing: false,
  trouble: null,
  lastSyncedAt: null,
  durable: true,
};

type Handlers = { onUser: (user: User) => void; onSignedOut: () => void };

function nextBatch(queue: Change[]): Change[] {
  const batch: Change[] = [];
  let size = 0;
  for (const change of queue) {
    size += JSON.stringify(change).length;
    if (batch.length === MAX_BATCH || (batch.length > 0 && size > MAX_BATCH_CHARS)) break;
    batch.push(change);
  }
  return batch;
}

export class LocalStore {
  private snapshot: LocalSnapshot = EMPTY_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private server = new Map<string, Task>();
  private outbox: Change[] = [];
  private unsaved: Change[] = [];
  private cursor: string | null = null;
  private clientId = newId();
  private lastOrder = 0;
  private db: LocalDatabase | null = null;
  private channel: BroadcastChannel | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | null = null;
  private again = false;
  private projectedFrom: unknown[] = [null, null, null];
  private closed = false;

  constructor(
    readonly userId: string,
    private readonly handlers: Handlers,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): LocalSnapshot => this.snapshot;

  async open(): Promise<void> {
    try {
      this.db = await LocalDatabase.open(this.userId);
      this.clientId = await this.db.claimClientId(this.clientId);
      await this.reload();
    } catch (error) {
      console.error("Local storage is unavailable", error);
      this.db = null;
    }
    if (this.closed) {
      this.db?.close();
      return;
    }
    this.publish({ ready: this.cursor !== null, durable: this.db !== null, online: navigator.onLine });
    if (typeof BroadcastChannel === "function") {
      this.channel = new BroadcastChannel(`taps-${this.userId}`);
      this.channel.onmessage = () => void this.reload().then(() => this.publish({ ready: this.cursor !== null }));
    }
    window.addEventListener("online", this.wake);
    window.addEventListener("offline", this.wentOffline);
    document.addEventListener("visibilitychange", this.wake);
    this.timer = setInterval(() => {
      if (document.visibilityState === "visible" || this.outbox.length) void this.sync();
    }, POLL_MS);
    void this.sync();
  }

  close(): void {
    this.closed = true;
    clearInterval(this.timer);
    window.removeEventListener("online", this.wake);
    window.removeEventListener("offline", this.wentOffline);
    document.removeEventListener("visibilitychange", this.wake);
    this.channel?.close();
    this.db?.close();
  }

  async edit(...edits: Edit[]): Promise<void> {
    const now = Date.now();
    const added = new Map(edits.flatMap((e) => (e.type === "task.create" ? [[e.taskId, e.fields.title] as const] : [])));
    const changes = edits.map((edit): Change => {
      this.lastOrder = Math.max(this.lastOrder + 1, now * 1000);
      const known = this.server.get(edit.taskId);
      const label = added.get(edit.taskId) ?? this.snapshot.tasks.get(edit.taskId)?.title ?? "a task";
      return {
        ...edit,
        id: newId(),
        at: new Date(now).toISOString(),
        order: this.lastOrder,
        label,
        ...(known && { seen: ("seen" in edit && edit.seen) || known.fieldTimes }),
      };
    });
    this.outbox = [...this.outbox, ...changes];
    this.unsaved = [...this.unsaved, ...changes];
    this.publish({});
    try {
      await this.db?.queue(changes);
      if (this.db) this.unsaved = this.unsaved.filter((c) => !changes.includes(c));
      this.channel?.postMessage("queued");
    } catch (error) {
      console.error("Could not store a change on this device", error);
      this.publish({ durable: false });
    }
    void this.sync();
  }

  async dismiss(noticeId: string): Promise<void> {
    this.publish({ notices: this.snapshot.notices.filter((n) => n.id !== noticeId) });
    await this.db?.dismiss(noticeId).catch(() => undefined);
    this.channel?.postMessage("dismissed");
  }

  sync(): Promise<void> {
    this.again = true;
    this.running ??= this.syncUntilDone().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private readonly wake = (): void => {
    if (document.visibilityState === "visible" || this.outbox.length) void this.sync();
  };

  private readonly wentOffline = (): void => this.publish({ online: false });

  private async syncUntilDone(): Promise<void> {
    while (this.again && !this.closed) {
      this.again = false;
      if (!navigator.onLine) {
        this.publish({ online: false });
        return;
      }
      try {
        if (this.outbox.length || !this.snapshot.ready) this.publish({ syncing: true });
        await this.alone(() => this.exchange());
        this.publish({ syncing: false, online: true, trouble: null });
      } catch (error) {
        if (this.closed) return;
        this.fail(error);
        return;
      }
    }
  }

  private async alone(work: () => Promise<void>): Promise<void> {
    if (navigator.locks) await navigator.locks.request(`taps-sync-${this.userId}`, work);
    else await work();
  }

  private fail(error: unknown): void {
    if (error instanceof ApiError && error.status === 0) {
      this.publish({ syncing: false, online: false });
    } else if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      this.publish({ syncing: false });
      this.handlers.onSignedOut();
    } else {
      console.error("Synchronizing failed", error);
      this.publish({ syncing: false, online: true, trouble: "Saving to your account is not working right now." });
    }
  }

  private async exchange(): Promise<void> {
    if (this.db) await this.reload();
    const received = new Set<string>();
    let position = this.cursor;
    let more = true;
    while ((more || this.outbox.length) && !this.closed) {
      if (this.signedInElsewhere()) return;
      const batch = nextBatch(this.outbox);
      const response = await api<SyncResponse>("/api/sync", {
        method: "POST",
        body: JSON.stringify({
          clientId: this.clientId,
          sentAt: new Date().toISOString(),
          cursor: position,
          changes: batch.map((change) => ({ ...change, order: undefined, label: undefined })),
        }),
      });
      if (this.closed || this.signedInElsewhere()) return;
      if (position === null || response.reset) response.tasks.forEach((t) => received.add(t.id));
      await this.accept(batch, response, received);
      position = response.cursor;
      more = response.hasMore;
    }
  }

  private signedInElsewhere(): boolean {
    const account = accountOf(loadTokens());
    return account !== null && account !== this.userId;
  }

  private async accept(batch: Change[], response: SyncResponse, received: Set<string>): Promise<void> {
    const at = new Date().toISOString();
    const sent = new Map(batch.map((change) => [change.id, change]));
    const fresh = response.results.flatMap((result) => {
      const change = sent.get(result.id);
      return change ? noticesFor(change, result, response.categories, at) : [];
    });
    const stale =
      response.reset && !response.hasMore ? [...this.server.keys()].filter((id) => !received.has(id)) : [];
    const removed = [...response.deleted, ...stale];

    const server = new Map(this.server);
    response.tasks.forEach((task) => server.set(task.id, task));
    removed.forEach((id) => server.delete(id));
    this.server = server;
    this.outbox = this.outbox.filter((change) => !sent.has(change.id));
    this.unsaved = this.unsaved.filter((change) => !sent.has(change.id));
    if (!response.hasMore) this.cursor = response.cursor;

    this.handlers.onUser(response.user);
    this.publish({
      ready: this.snapshot.ready || !response.hasMore,
      categories: response.categories,
      notices: [...this.snapshot.notices, ...fresh],
      lastSyncedAt: at,
    });
    const saving = this.db?.save({
      tasks: response.tasks,
      removed,
      sent: [...sent.keys()],
      notices: fresh,
      categories: response.categories,
      cursor: response.hasMore ? undefined : response.cursor,
      lastSyncedAt: at,
    });
    try {
      await saving;
    } catch (error) {
      console.error("Could not store tasks on this device", error);
      this.publish({ durable: false });
    }
    if (sent.size || response.tasks.length || removed.length) this.channel?.postMessage("synced");
  }

  private async reload(): Promise<void> {
    if (!this.db || this.closed) return;
    const saved = await this.db.load();
    const stored = new Set(saved.outbox.map((c) => c.id));
    this.server = new Map(saved.tasks.map((t) => [t.id, t]));
    this.outbox = [...saved.outbox, ...this.unsaved.filter((c) => !stored.has(c.id))];
    this.cursor = saved.cursor;
    this.lastOrder = Math.max(this.lastOrder, saved.outbox.at(-1)?.order ?? 0);
    this.publish({ categories: saved.categories, notices: saved.notices, lastSyncedAt: saved.lastSyncedAt });
  }

  private publish(change: Partial<LocalSnapshot>): void {
    const categories = change.categories ?? this.snapshot.categories;
    const basis = [this.server, this.outbox, categories];
    const same = this.projectedFrom.every((part, index) => part === basis[index]);
    this.projectedFrom = basis;
    this.snapshot = {
      ...this.snapshot,
      ...change,
      tasks: same ? this.snapshot.tasks : project(this.server, this.outbox, categories),
      pending: this.outbox.length,
      waiting: new Set(this.outbox.map((c) => c.taskId)),
    };
    this.listeners.forEach((listener) => listener());
  }
}
