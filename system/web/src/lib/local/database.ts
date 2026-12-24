import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from "idb";
import type { Category, Task } from "../types";
import type { Change } from "./changes";
import type { Notice } from "./notices";

interface Schema extends DBSchema {
  tasks: { key: string; value: Task };
  outbox: { key: string; value: Change };
  notices: { key: string; value: Notice };
  meta: { key: string; value: unknown };
}

export type Saved = {
  tasks: Task[];
  outbox: Change[];
  notices: Notice[];
  categories: Category[];
  cursor: string | null;
  clientId: string | null;
  lastSyncedAt: string | null;
};

export type SyncWrite = {
  tasks: Task[];
  removed: string[];
  sent: string[];
  notices: Notice[];
  categories: Category[];
  cursor?: string;
  lastSyncedAt: string;
};

const nameFor = (userId: string) => `taps-${userId}`;

export class LocalDatabase {
  private constructor(private readonly db: IDBPDatabase<Schema>) {}

  static async open(userId: string): Promise<LocalDatabase> {
    const db = await openDB<Schema>(nameFor(userId), 1, {
      upgrade(fresh) {
        fresh.createObjectStore("tasks", { keyPath: "id" });
        fresh.createObjectStore("outbox", { keyPath: "id" });
        fresh.createObjectStore("notices", { keyPath: "id" });
        fresh.createObjectStore("meta");
      },
      blocking(_current, _blocked, event) {
        (event.target as IDBDatabase).close();
      },
    });
    return new LocalDatabase(db);
  }

  static remove(userId: string): Promise<void> {
    return deleteDB(nameFor(userId));
  }

  close(): void {
    this.db.close();
  }

  async load(): Promise<Saved> {
    const tx = this.db.transaction(["tasks", "outbox", "notices", "meta"]);
    const meta = tx.objectStore("meta");
    const [tasks, outbox, notices, categories, cursor, clientId, lastSyncedAt] = await Promise.all([
      tx.objectStore("tasks").getAll(),
      tx.objectStore("outbox").getAll(),
      tx.objectStore("notices").getAll(),
      meta.get("categories"),
      meta.get("cursor"),
      meta.get("clientId"),
      meta.get("lastSyncedAt"),
    ]);
    return {
      tasks,
      outbox: outbox.sort((a, b) => a.order - b.order),
      notices,
      categories: (categories as Category[] | undefined) ?? [],
      cursor: (cursor as string | undefined) ?? null,
      clientId: (clientId as string | undefined) ?? null,
      lastSyncedAt: (lastSyncedAt as string | undefined) ?? null,
    };
  }

  async claimClientId(proposed: string): Promise<string> {
    const tx = this.db.transaction("meta", "readwrite");
    const existing = (await tx.store.get("clientId")) as string | undefined;
    if (!existing) await tx.store.put(proposed, "clientId");
    await tx.done;
    return existing ?? proposed;
  }

  async queue(changes: Change[]): Promise<void> {
    const tx = this.db.transaction("outbox", "readwrite", { durability: "strict" });
    await Promise.all([...changes.map((change) => tx.store.put(change)), tx.done]);
  }

  async dismiss(noticeId: string): Promise<void> {
    await this.db.delete("notices", noticeId);
  }

  async save(write: SyncWrite): Promise<void> {
    const tx = this.db.transaction(["tasks", "outbox", "notices", "meta"], "readwrite");
    const tasks = tx.objectStore("tasks");
    const outbox = tx.objectStore("outbox");
    const notices = tx.objectStore("notices");
    const meta = tx.objectStore("meta");
    await Promise.all([
      ...write.tasks.map((task) => tasks.put(task)),
      ...write.removed.map((id) => tasks.delete(id)),
      ...write.sent.map((id) => outbox.delete(id)),
      ...write.notices.map((notice) => notices.put(notice)),
      meta.put(write.categories, "categories"),
      meta.put(write.lastSyncedAt, "lastSyncedAt"),
      ...(write.cursor === undefined ? [] : [meta.put(write.cursor, "cursor")]),
      tx.done,
    ]);
  }
}
